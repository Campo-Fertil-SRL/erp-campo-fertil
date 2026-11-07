// Estado de resultados de los camiones mes a mes (FB-081), de toda la flota o de un camión.
//   Resultado = Facturación − Liquidación choferes − Leyes sociales − Gastos de viajes − Combustible − Mantenimientos
//               − Peajes − Amortizaciones − Gastos fijos − Revisión técnica − Otros gastos
// · Facturación: viajes con camión propio a terceros (el cliente no es Campo Fértil: los viajes internos no se facturan).
// · Liquidación choferes: comisión de cada viaje (también los internos: el chofer cobra igual) + sueldo fijo del mes,
//   repartido entre los camiones según los viajes del chofer, + ajustes del chofer marcados «Liquidación» (FB-102).
//   Los ajustes marcados «Gastos de viaje» van a esa línea; se reparten igual que el sueldo, en el mes de su fecha.
// · Gastos de flota por categoría (leyes sociales, seguro, patente, rastreo, revisión técnica, otros), combustible,
//   mantenimientos (repuestos + mano de obra o servicio completo, y cubiertas) — los del acoplado van al tractor con
//   el que viajó ese mes (o al de su equipo).
// · Amortización: valor mensual cargado a mano por camión desde un mes, por una cantidad de meses o hasta que se carga uno nuevo.
// · Indicador: litros de gasoil / km recorrido (km informados por mes, FB-088; si no hay, por el odómetro de las cargas).
// · Km cargados (FB-099): suma de los km cargados de los viajes del mes (o los reales, si el viaje no los tiene) y su
//   % sobre los km recorridos del mes.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { costosFlota } from "./rentabilidad";
import { cero, costoKmDelMes, dec, kmPorOdometro, repartir } from "./calculos";
import { kmInformados } from "../flota/kmMensual";
import { lineasPorCategoria } from "../flota/categoriasGasto";
import { repartirGasto, type CriterioReparto } from "../rentabilidadFlota/calculos";

export const LINEAS = [
  ["facturacion", "Facturación"],
  ["liquidacionChoferes", "Liquidación choferes"],
  ["leyesSociales", "Leyes sociales"],
  ["gastosViaje", "Gastos de viajes"],
  ["combustible", "Combustible"],
  ["mantenimiento", "Mantenimientos (service)"],
  ["cubiertas", "Cubiertas"],
  ["peajes", "Peajes"],
  ["amortizacion", "Amortizaciones"],
  ["gastosFijos", "Gastos fijos (seguro, patente, rastreo)"],
  ["revisionTecnica", "Revisión técnica"],
  ["otros", "Otros gastos"],
] as const;
export type Linea = (typeof LINEAS)[number][0];
export type Lineas = Record<Linea, Decimal>;
export const COSTOS: Linea[] = LINEAS.map(([k]) => k).filter((k) => k !== "facturacion");

/** Categoría de gasto de flota → línea del estado de resultados: la que tiene configurada la categoría (FB-150) o,
 *  si no está, la de siempre. */
export function lineaDeGasto(categoria: string, lineas?: Map<string, string>): Linea {
  const conf = lineas?.get(categoria);
  if (conf && LINEAS.some(([k]) => k === conf) && conf !== "facturacion") return conf as Linea;
  if (categoria === "LEYES_SOCIALES") return "leyesSociales";
  if (categoria === "PEAJE") return "peajes";
  if (["SEGURO", "PATENTE", "RASTREO"].includes(categoria)) return "gastosFijos";
  if (categoria === "VTV") return "revisionTecnica";
  return "otros";
}

const vacias = (): Lineas => Object.fromEntries(LINEAS.map(([k]) => [k, cero()])) as Lineas;
export const resultadoDe = (l: Lineas) => COSTOS.reduce((a, k) => a.sub(l[k]), l.facturacion);

export { costoKmDelMes } from "./calculos";

/** Meses entre el inicio de «desde» y el de «mes» (0 = el mismo mes). */
const mesesDesde = (desde: Date, mes: Date) => (mes.getUTCFullYear() - desde.getUTCFullYear()) * 12 + mes.getUTCMonth() - desde.getUTCMonth();

/** Valor de amortización que rige en un mes: el último cargado con «desde» hasta ese mes; si se cargó por una
 *  cantidad de meses (FB-134), después de la última cuota ya no amortiza. */
export function amortizacionDelMes(registros: { desde: Date; valorMensual: { toString(): string }; cuotas?: number | null }[], mes: Date): Decimal {
  const r = registros.filter((x) => x.desde.getTime() <= mes.getTime()).sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
  if (!r || (r.cuotas && mesesDesde(r.desde, mes) >= r.cuotas)) return cero();
  return dec(r.valorMensual);
}

/** "2026-07" → primer y último día del mes (UTC). */
export function limitesMes(mes: string) {
  const [y, m] = mes.split("-").map(Number);
  return { ini: new Date(Date.UTC(y, m - 1, 1)), fin: new Date(Date.UTC(y, m, 0)) };
}
export function mesesEntre(desde: string, hasta: string): string[] {
  const res: string[] = [];
  let [y, m] = desde.split("-").map(Number);
  const [y2, m2] = hasta.split("-").map(Number);
  while ((y < y2 || (y === y2 && m <= m2)) && res.length < 36) { res.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return res;
}

/** Desglose de la liquidación de choferes (FB-098): comisión de sus viajes y sueldo fijo, por chofer. */
export interface LiqChofer { comision: Decimal; sueldo: Decimal; ajustes: Decimal; viajes: number }
export interface MesResultado { mes: string; lineas: Lineas; resultado: Decimal; km: number; litros: Decimal; litrosKm: Decimal | null; viajes: number; kmCargados: number; pctCargados: Decimal | null; choferes: Map<number, LiqChofer> }

/** Un renglón de lo que compone una línea del resultado (FB-151): para el popup del estado de resultados. */
export interface ItemDetalle { mes: string; linea: Linea; camionId: number | null; fecha: string | null; concepto: string; importe: Decimal; grupo: string | null } // grupo: cliente, chofer o categoría (para agrupar en el popup)

/** Estado de resultados de un mes, por camión (tractor). Con `det`, anota además de dónde sale cada importe. */
async function mesPorCamion(mes: string, det?: ItemDetalle[]) {
  const { ini, fin } = limitesMes(mes);
  const lineasCat = await lineasPorCategoria(); // FB-150
  const costosKm = await prisma.costoKmEstimado.findMany({ where: { desde: { lte: fin } } }); // FB-155
  const [viajes, equipos, unidades, choferes, ajustes, gastos, amort, cargas, previas] = await Promise.all([
    prisma.viaje.findMany({
      where: { fecha: { gte: ini, lte: fin }, estado: { not: "CANCELADO" }, tipoTransporte: { not: "CONTRATADO" }, camionId: { not: null } },
      include: { cliente: { select: { interno: true, razonSocial: true } }, gastos: { where: { anulado: false } }, chofer: { select: { apellido: true, nombre: true } } },
    }),
    prisma.equipo.findMany({ where: { categoria: { in: ["CAMION", "ACOPLADO"] } }, select: { id: true, categoria: true, patente: true, interno: true, valorAsegurado: true } }),
    prisma.unidad.findMany({ where: { activo: true }, select: { camionId: true, acopladoId: true } }),
    prisma.chofer.findMany({ where: { sueldoFijo: { gt: 0 } }, select: { id: true, sueldoFijo: true, apellido: true, nombre: true } }),
    // Ajustes del chofer que van al resultado (FB-102)
    prisma.ajusteChofer.findMany({ where: { anulado: false, fecha: { gte: ini, lte: fin }, imputacion: { in: ["LIQUIDACION", "GASTO_VIAJE"] } }, select: { choferId: true, tipo: true, importe: true, imputacion: true, fecha: true, numero: true, concepto: true, chofer: { select: { apellido: true, nombre: true } } } }),
    prisma.gastoFlota.findMany({ where: { activo: true, fecha: { gte: ini, lte: fin } }, select: { equipoId: true, categoria: true, importe: true, fecha: true, descripcion: true, categoriaDef: { select: { nombre: true } } } }),
    prisma.amortizacionCamion.findMany({ where: { desde: { lte: fin } } }),
    prisma.cargaCombustible.findMany({ where: { activo: true, fecha: { gte: ini, lte: fin } }, select: { equipoId: true, litros: true, odometro: true } }),
    prisma.cargaCombustible.groupBy({ by: ["equipoId"], where: { activo: true, fecha: { lt: ini }, odometro: { not: null } }, _max: { odometro: true } }),
  ]);
  const camiones = equipos.filter((e) => e.categoria === "CAMION").map((e) => e.id);
  const equiposValor = new Map(equipos.map((e) => [e.id, e.valorAsegurado]));
  const acoplados = equipos.filter((e) => e.categoria === "ACOPLADO").map((e) => e.id);
  const porCamion = new Map<number, Lineas>();
  const de = (id: number) => { if (!porCamion.has(id)) porCamion.set(id, vacias()); return porCamion.get(id)!; };
  const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
  const anotar = (t: number | null, l: Linea, v: Decimal, concepto: string, fecha?: Date | null, grupo?: string | null) => { if (det && !v.isZero()) det.push({ mes, linea: l, camionId: t, fecha: iso(fecha), concepto, importe: v, grupo: grupo ?? null }); };
  const sumar = (id: number, l: Linea, v: Decimal, concepto?: string, fecha?: Date | null, grupo?: string | null) => { const x = de(id); x[l] = x[l].add(v); if (concepto) anotar(id, l, v, concepto, fecha, grupo); };
  const sinAsignar = vacias();
  const aSinAsignar = (l: Linea, v: Decimal, concepto: string, fecha?: Date | null, grupo?: string | null) => { sinAsignar[l] = sinAsignar[l].add(v); anotar(null, l, v, `${concepto} (sin camión asignado)`, fecha, grupo); };
  const nv = (n: number) => `V-${String(n).padStart(5, "0")}`;
  const nch = (c: { apellido: string; nombre: string } | null | undefined) => (c ? `${c.apellido}, ${c.nombre}` : "sin chofer");
  // Desglose de la liquidación de choferes (FB-098): camión (null = sin camión en el mes) y chofer
  const liq: { camionId: number | null; choferId: number; comision: Decimal; sueldo: Decimal; ajustes: Decimal; viajes: number }[] = [];

  // Viajes: facturación a terceros, comisión del chofer, gastos y peajes
  for (const v of viajes) {
    const t = v.camionId!;
    if (!v.cliente.interno && !v.movimientoInterno) sumar(t, "facturacion", dec(v.importe), `Viaje ${nv(v.numero)} · ${v.cliente.razonSocial}`, v.fecha, v.cliente.razonSocial); // FB-132: el interno no se factura
    sumar(t, "liquidacionChoferes", dec(v.comisionImporte), `Comisión del viaje ${nv(v.numero)} · ${nch(v.chofer)}`, v.fecha, nch(v.chofer));
    if (v.choferId) liq.push({ camionId: t, choferId: v.choferId, comision: dec(v.comisionImporte), sueldo: cero(), ajustes: cero(), viajes: 1 });
    for (const g of v.gastos) sumar(t, g.tipo === "PEAJE" ? "peajes" : "gastosViaje", dec(g.importe), `${g.tipo === "PEAJE" ? "Peaje" : g.tipo === "VIATICO" ? "Viático" : "Gasto"} del viaje ${nv(v.numero)}${g.descripcion ? ` · ${g.descripcion}` : ""}`, g.fecha ?? v.fecha, g.tipo === "PEAJE" ? "Peajes de viajes" : g.tipo === "VIATICO" ? "Viáticos" : "Gastos de viajes");
  }
  // Sueldos fijos del mes (sueldo mensual completo), repartidos entre los camiones según los viajes del chofer
  for (const ch of choferes) {
    const sueldo = dec(ch.sueldoFijo);
    const pesos = new Map<number, number>();
    for (const v of viajes.filter((x) => x.choferId === ch.id)) pesos.set(v.camionId!, (pesos.get(v.camionId!) ?? 0) + 1);
    if (!pesos.size) { aSinAsignar("liquidacionChoferes", sueldo, `Sueldo fijo de ${nch(ch)}`, null, nch(ch)); liq.push({ camionId: null, choferId: ch.id, comision: cero(), sueldo, ajustes: cero(), viajes: 0 }); continue; }
    for (const [t, parte] of repartir(sueldo, pesos)) { sumar(t, "liquidacionChoferes", parte, `Sueldo fijo de ${nch(ch)}${pesos.size > 1 ? ` (parte según sus viajes: ${pesos.get(t)} de ${[...pesos.values()].reduce((a, b) => a + b, 0)})` : ""}`, null, nch(ch)); liq.push({ camionId: t, choferId: ch.id, comision: cero(), sueldo: parte, ajustes: cero(), viajes: 0 }); }
  }
  // Ajustes del chofer (FB-102): a favor suman costo, en contra lo restan; se reparten según sus viajes del mes
  for (const a of ajustes) {
    const v = a.tipo === "A_FAVOR" ? dec(a.importe) : dec(a.importe).neg();
    const linea: Linea = a.imputacion === "LIQUIDACION" ? "liquidacionChoferes" : "gastosViaje";
    const pesos = new Map<number, number>();
    for (const x of viajes.filter((y) => y.choferId === a.choferId)) pesos.set(x.camionId!, (pesos.get(x.camionId!) ?? 0) + 1);
    const partes = pesos.size ? repartir(v, pesos) : new Map<number | null, Decimal>([[null, v]]);
    for (const [t, parte] of partes) {
      const conc = `Ajuste AJ-${String(a.numero).padStart(5, "0")} ${a.tipo === "A_FAVOR" ? "a favor" : "en contra"} de ${nch(a.chofer)} · ${a.concepto}${partes.size > 1 ? " (parte)" : ""}`;
      const grupo = linea === "liquidacionChoferes" ? nch(a.chofer) : "Ajustes de choferes";
      if (t === null) aSinAsignar(linea, parte, conc, a.fecha, grupo); else sumar(t, linea, parte, conc, a.fecha, grupo);
      if (linea === "liquidacionChoferes") liq.push({ camionId: t, choferId: a.choferId, comision: cero(), sueldo: cero(), ajustes: parte, viajes: 0 });
    }
  }
  // Acoplado → tractor(es) con que viajó en el mes (o el de su equipo)
  const destinoAcoplado = new Map<number, Map<number, number>>();
  for (const a of acoplados) {
    const pesos = new Map<number, number>();
    for (const v of viajes.filter((x) => x.acopladoId === a)) pesos.set(v.camionId!, (pesos.get(v.camionId!) ?? 0) + 1);
    if (!pesos.size) { const u = unidades.find((x) => x.acopladoId === a); if (u) pesos.set(u.camionId, 1); }
    destinoAcoplado.set(a, pesos);
  }
  const nombreEq = new Map(equipos.map((e) => [e.id, e.patente ?? e.interno]));
  const imputar = (equipoId: number, l: Linea, v: Decimal, concepto = "", fecha?: Date | null, grupo?: string | null) => {
    if (v.isZero()) return;
    if (camiones.includes(equipoId)) return sumar(equipoId, l, v, concepto, fecha, grupo);
    const pesos = destinoAcoplado.get(equipoId);
    const conc = `${concepto} · acoplado ${nombreEq.get(equipoId) ?? ""}`;
    if (!pesos?.size) { aSinAsignar(l, v, conc, fecha, grupo); return; }
    for (const [t, parte] of repartir(v, pesos)) sumar(t, l, parte, `${conc}${pesos.size > 1 ? " (parte según sus viajes)" : ""}`, fecha, grupo);
  };
  // Combustible, mantenimientos (y cubiertas) desde el cálculo de flota de siempre
  const flota = await costosFlota([...camiones, ...acoplados], ini, fin);
  for (const [id, f] of flota) {
    const nCargas = cargas.filter((c) => c.equipoId === id).length;
    imputar(id, "combustible", f.combustible, `Cargas de combustible del mes${nCargas ? ` (${nCargas})` : ""}`, null, "Combustible");
    imputar(id, "mantenimiento", f.mantenimiento, "Mantenimientos del mes", null, "Mantenimientos");
    imputar(id, "cubiertas", f.cubiertas, "Cubiertas (compra al instalarlas, reparaciones y recapados)", null, "Cubiertas");
  }
  for (const g of gastos) if (camiones.includes(g.equipoId) || acoplados.includes(g.equipoId)) imputar(g.equipoId, lineaDeGasto(g.categoria, lineasCat), dec(g.importe), `${g.categoriaDef?.nombre ?? g.categoria} · ${g.descripcion}`, g.fecha, g.categoriaDef?.nombre ?? g.categoria);
  // Amortizaciones
  for (const t of camiones) {
    const v = amortizacionDelMes(amort.filter((a) => a.equipoId === t), ini);
    if (v.gt(0)) sumar(t, "amortizacion", v, "Amortización mensual del camión", null, "Amortización");
  }
  // Litros y km por camión: los km informados por Administración (FB-088) mandan; si no, el odómetro de las cargas
  const informados = await kmInformados(mes, mes);
  const indicadores = new Map<number, { km: number; litros: Decimal }>(camiones.map((t) => {
    const cs = cargas.filter((c) => c.equipoId === t);
    const km = informados.get(`${t}|${mes}`) ?? kmPorOdometro(cs.filter((c) => c.odometro !== null).map((c) => c.odometro!), previas.find((p) => p.equipoId === t)?._max.odometro ?? null);
    return [t, { km, litros: cs.reduce((a, c) => a.add(dec(c.litros)), cero()) }];
  }));
  // FB-155: service y cubiertas estimados = km del mes × $/km general (hasta que haya datos reales: entonces se carga 0)
  for (const [tipo, linea, nombre] of [["SERVICE", "mantenimiento", "Service"], ["CUBIERTAS", "cubiertas", "Cubiertas"]] as const) {
    const costoKm = costoKmDelMes(costosKm, ini, tipo);
    if (costoKm.gt(0)) for (const t of camiones) {
      const km = indicadores.get(t)?.km ?? 0;
      if (km > 0) sumar(t, linea, costoKm.mul(km).toDecimalPlaces(2), `${nombre} estimado: ${km.toLocaleString("es-AR")} km × $ ${costoKm.toString()}/km`, null, `${nombre} estimado ($/km)`);
    }
  }
  // FB-161: gastos compartidos entre equipos (se reparten con el mismo criterio que en Rentabilidad de flota) y
  // generales de flota (sin camión asignado)
  const compartidos = await prisma.gastoCompartidoFlota.findMany({ where: { activo: true, fecha: { gte: ini, lte: fin } }, include: { equipos: true, categoriaDef: { select: { nombre: true } } } });
  for (const g of compartidos) {
    const linea = lineaDeGasto(g.categoria, lineasCat);
    const conc = `GC-${String(g.id).padStart(5, "0")} ${g.categoriaDef?.nombre ?? g.categoria} · ${g.descripcion}`;
    if (g.alcance === "GENERAL" || !g.equipos.length) { aSinAsignar(linea, dec(g.importe), `${conc} (general de flota)`, g.fecha, g.categoriaDef?.nombre ?? g.categoria); continue; }
    const bases = new Map(g.equipos.map((x) => {
      const mios = viajes.filter((v) => v.camionId === x.equipoId || v.acopladoId === x.equipoId);
      const km = indicadores.get(x.equipoId)?.km || informados.get(`${x.equipoId}|${mes}`) || mios.reduce((a, v) => a + (v.kmReales ?? v.kmCargados ?? v.kmEstimados ?? 0), 0);
      return [x.equipoId, { km, viajes: mios.length, dias: new Set(mios.map((v) => v.fecha.toISOString().slice(0, 10))).size, valorAsegurado: Number(equiposValor.get(x.equipoId) ?? 0), porcentaje: Number(x.porcentaje ?? 0) }];
    }));
    for (const [eq, parte] of repartirGasto(g.importe.toString(), (g.criterio ?? "IGUALES") as CriterioReparto, bases).partes) imputar(eq, linea, parte, `${conc} (parte del compartido)`, g.fecha, g.categoriaDef?.nombre ?? g.categoria);
  }
  const viajesPorCamion = new Map<number, number>(), kmCargadosPorCamion = new Map<number, number>();
  for (const v of viajes) {
    viajesPorCamion.set(v.camionId!, (viajesPorCamion.get(v.camionId!) ?? 0) + 1);
    kmCargadosPorCamion.set(v.camionId!, (kmCargadosPorCamion.get(v.camionId!) ?? 0) + (v.kmCargados ?? v.kmReales ?? 0));
  }
  return { porCamion, sinAsignar, indicadores, viajesPorCamion, kmCargadosPorCamion, liq };
}

const litrosKm = (litros: Decimal, km: number) => (km > 0 ? litros.div(km).toDecimalPlaces(3) : null);
const pctKm = (cargados: number, km: number) => (km > 0 && cargados > 0 ? new Decimal(cargados).div(km).mul(100).toDecimalPlaces(1) : null);

/** Estado de resultados mes a mes de toda la flota (camionId vacío) o de un camión. */
export async function resultadoCamiones(desde: string, hasta: string, camionId?: number | null) {
  const meses: MesResultado[] = [];
  for (const mes of mesesEntre(desde, hasta)) {
    const m = await mesPorCamion(mes);
    const lineas = vacias();
    const ids = camionId ? [camionId] : [...new Set([...m.porCamion.keys(), ...m.indicadores.keys()])];
    for (const id of ids) { const l = m.porCamion.get(id); if (l) for (const [k] of LINEAS) lineas[k] = lineas[k].add(l[k]); }
    if (!camionId) for (const [k] of LINEAS) lineas[k] = lineas[k].add(m.sinAsignar[k]);
    // Km recorridos: el total del mes de los camiones. Litros/km: solo de los camiones con km (para no mezclar litros sin km)
    const conKm = ids.map((id) => m.indicadores.get(id)).filter((x): x is { km: number; litros: Decimal } => !!x && x.km > 0);
    const km = conKm.reduce((a, x) => a + x.km, 0);
    const litros = conKm.reduce((a, x) => a.add(x.litros), cero());
    const kmCargados = ids.reduce((a, id) => a + (m.kmCargadosPorCamion.get(id) ?? 0), 0);
    const choferes = new Map<number, LiqChofer>();
    for (const x of m.liq.filter((x) => (x.camionId === null ? !camionId : ids.includes(x.camionId)))) {
      const c = choferes.get(x.choferId) ?? { comision: cero(), sueldo: cero(), ajustes: cero(), viajes: 0 };
      choferes.set(x.choferId, { comision: c.comision.add(x.comision), sueldo: c.sueldo.add(x.sueldo), ajustes: c.ajustes.add(x.ajustes), viajes: c.viajes + x.viajes });
    }
    meses.push({ mes, lineas, resultado: resultadoDe(lineas), km, litros, litrosKm: litrosKm(litros, km), viajes: ids.reduce((a, id) => a + (m.viajesPorCamion.get(id) ?? 0), 0), kmCargados, pctCargados: pctKm(kmCargados, km), choferes });
  }
  const total = vacias();
  const choferesTotal = new Map<number, LiqChofer>();
  for (const m of meses) for (const [id, x] of m.choferes) { const c = choferesTotal.get(id) ?? { comision: cero(), sueldo: cero(), ajustes: cero(), viajes: 0 }; choferesTotal.set(id, { comision: c.comision.add(x.comision), sueldo: c.sueldo.add(x.sueldo), ajustes: c.ajustes.add(x.ajustes), viajes: c.viajes + x.viajes }); }
  const nombres = new Map((await prisma.chofer.findMany({ where: { id: { in: [...choferesTotal.keys()] } }, select: { id: true, numero: true, apellido: true, nombre: true } })).map((c) => [c.id, { numero: c.numero, nombre: `${c.numero} - ${c.apellido}, ${c.nombre}` }]));
  for (const m of meses) for (const [k] of LINEAS) total[k] = total[k].add(m.lineas[k]);
  const km = meses.reduce((a, m) => a + m.km, 0), litros = meses.reduce((a, m) => a.add(m.litros), cero());
  const kmCargadosTotal = meses.reduce((a, m) => a + m.kmCargados, 0);
  // Ajustes del período sin clasificar (FB-102): no entran al resultado hasta que se elija a qué van
  const meses0 = mesesEntre(desde, hasta);
  const ajustesSinClasificar = meses0.length ? await prisma.ajusteChofer.count({ where: { anulado: false, imputacion: null, fecha: { gte: limitesMes(meses0[0]).ini, lte: limitesMes(meses0.at(-1)!).fin } } }) : 0;
  return {
    ajustesSinClasificar,
    meses, total: { lineas: total, resultado: resultadoDe(total), km, litros, litrosKm: litrosKm(litros, km), viajes: meses.reduce((a, m) => a + m.viajes, 0), kmCargados: kmCargadosTotal, pctCargados: pctKm(kmCargadosTotal, km), choferes: choferesTotal },
    // Choferes con algo en el período, por su número (FB-129)
    choferes: [...choferesTotal.keys()].map((id) => ({ id, numero: nombres.get(id)?.numero ?? 0, nombre: nombres.get(id)?.nombre ?? `Chofer ${id}` })).sort((a, b) => a.numero - b.numero),
  };
}

/** Amortización vigente de cada camión (para la pantalla). */
export async function amortizacionesVigentes() {
  const [camiones, regs] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: "CAMION", activo: true }, orderBy: { interno: "asc" }, select: { id: true, interno: true, patente: true } }),
    prisma.amortizacionCamion.findMany({ orderBy: { desde: "desc" } }),
  ]);
  return camiones.map((c) => ({ ...c, historial: regs.filter((r) => r.equipoId === c.id) }));
}

/** De dónde sale una línea del estado de resultados (FB-151): cada importe que la compone, mes a mes, del camión
 *  elegido o de toda la flota (con lo que no tiene camión asignado). Mismo cálculo que la tabla. */
export async function detalleLinea(desde: string, hasta: string, linea: Linea, camionId?: number | null) {
  const items: ItemDetalle[] = [];
  for (const mes of mesesEntre(desde, hasta)) {
    const det: ItemDetalle[] = [];
    await mesPorCamion(mes, det);
    items.push(...det.filter((d) => d.linea === linea && (camionId ? d.camionId === camionId : true)));
  }
  return items.sort((a, b) => a.mes.localeCompare(b.mes) || (a.fecha ?? "").localeCompare(b.fecha ?? "") || a.concepto.localeCompare(b.concepto));
}
