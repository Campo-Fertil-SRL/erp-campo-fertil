// Rentabilidad integrada (Etapa 8): transporte, flota, agricultura, compras y finanzas en un solo cálculo.
// Cada operación se toma UNA sola vez desde el módulo que la registra (sin duplicar):
//   viajes → ingresos, comisiones, gastos de viaje; combustible → cargas; mantenimiento → repuestos del stock + mano de obra;
//   cubiertas → compra al instalarse + reparaciones; gastos de flota; labores e insumos; gastos agrícolas;
//   estructura → facturas de proveedores marcadas como gasto + gastos directos de caja/banco.
// Las facturas de proveedores comunes, los pagos y las cobranzas NO son costo/ingreso (son deuda y dinero).
import { lineasPorCategoria } from "../flota/categoriasGasto";
import { kmInformados, mesIso } from "../flota/kmMensual";
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { resultadoViaje, numeroViaje } from "../viajes/calculos";
import { diasParado } from "../flota/estados";
import { cero, componentesVacios, costoKmDelMes, costoTotal, dec, diasPeriodo, indicadoresCamion, kmPorOdometro, repartir, sueldoProrrateado, type ComponentesCamion } from "./calculos";
import { costoSueldosPorArea } from "../sueldos/sueldos";

const CAT_SEGUROS = ["SEGURO", "PATENTE", "VTV"];
const CAT_PROPIAS = ["LEYES_SOCIALES", "SEGURO", "PATENTE", "RASTREO", "VTV", "PEAJE", "LAVADO", "MULTA", "OTRO"];

/** Costos de flota (mantenimiento, cubiertas, gastos) y combustible de un conjunto de equipos en el período, por equipo. */
export async function costosFlota(equipoIds: number[], desde: Date, hasta: Date) {
  const rango = { gte: desde, lte: hasta };
  const lineasCat = await lineasPorCategoria(); // FB-150
  const [cargas, mants, gastos, inst, eventos] = await Promise.all([
    prisma.cargaCombustible.findMany({ where: { equipoId: { in: equipoIds }, activo: true, fecha: rango } }),
    prisma.mantenimiento.findMany({ where: { equipoId: { in: equipoIds }, anulado: false, fecha: rango } }),
    prisma.gastoFlota.findMany({ where: { equipoId: { in: equipoIds }, activo: true, fecha: rango } }),
    prisma.instalacionCubierta.findMany({ where: { equipoId: { in: equipoIds }, fechaInstalacion: rango }, include: { cubierta: true } }),
    prisma.eventoCubierta.findMany({ where: { tipo: { in: ["REPARACION", "RECAPADO", "VUELTA_STOCK"] }, costo: { gt: 0 }, fecha: rango } }),
  ]);
  // Cubiertas: el costo de compra se imputa al equipo donde se instala por primera vez; reparaciones y recapados, al último equipo que la tuvo.
  const primeras = inst.length ? await prisma.instalacionCubierta.groupBy({ by: ["cubiertaId"], where: { cubiertaId: { in: inst.map((i) => i.cubiertaId) } }, _min: { id: true } }) : [];
  const primeraId = new Map(primeras.map((p) => [p.cubiertaId, p._min.id]));
  const ultimasInst = eventos.length ? await prisma.instalacionCubierta.findMany({ where: { cubiertaId: { in: eventos.map((e) => e.cubiertaId) }, equipoId: { in: equipoIds } }, orderBy: { fechaInstalacion: "asc" } }) : [];
  const res = new Map<number, { combustible: Decimal; combustibleImputado: Decimal; combustibleLabores: Decimal; mantenimiento: Decimal; cubiertas: Decimal; segurosImpuestos: Decimal; peajes: Decimal; otros: Decimal }>();
  const de = (id: number) => {
    if (!res.has(id)) res.set(id, { combustible: cero(), combustibleImputado: cero(), combustibleLabores: cero(), mantenimiento: cero(), cubiertas: cero(), segurosImpuestos: cero(), peajes: cero(), otros: cero() });
    return res.get(id)!;
  };
  for (const c of cargas) {
    const x = de(c.equipoId);
    x.combustible = x.combustible.add(dec(c.importe));
    if (c.viajeId) x.combustibleImputado = x.combustibleImputado.add(dec(c.importe));
    if (c.laborId) x.combustibleLabores = x.combustibleLabores.add(dec(c.importe));
  }
  for (const m of mants) de(m.equipoId).mantenimiento = de(m.equipoId).mantenimiento.add(dec(m.costoTotal));
  for (const g of gastos) {
    if (!g.equipoId) continue;
    const x = de(g.equipoId);
    // Peajes cargados como gasto (FB-150) van con los peajes; las categorías creadas por el usuario de gastos fijos o
    // revisión técnica, con seguros e impuestos; el resto, a otros (las de siempre, igual que antes)
    const linea = lineasCat.get(g.categoria) ?? (g.categoria === "PEAJE" ? "peajes" : "otros");
    if (linea === "peajes") x.peajes = x.peajes.add(dec(g.importe));
    else if (CAT_SEGUROS.includes(g.categoria) || (!CAT_PROPIAS.includes(g.categoria) && ["gastosFijos", "revisionTecnica"].includes(linea))) x.segurosImpuestos = x.segurosImpuestos.add(dec(g.importe));
    else x.otros = x.otros.add(dec(g.importe));
  }
  for (const i of inst) if (primeraId.get(i.cubiertaId) === i.id) de(i.equipoId).cubiertas = de(i.equipoId).cubiertas.add(dec(i.cubierta.costoCompra));
  for (const e of eventos) {
    const ult = ultimasInst.filter((i) => i.cubiertaId === e.cubiertaId && i.fechaInstalacion <= e.fecha).at(-1);
    if (ult) de(ult.equipoId).cubiertas = de(ult.equipoId).cubiertas.add(dec(e.costo));
  }
  return res;
}

export type AnalisisTransporte = Awaited<ReturnType<typeof analisisTransporte>>;

/** Rentabilidad del transporte en el período: por camión, viaje, chofer, cliente y circuito, con los costos de flota asignados. */
/** Parte de un mes («2026-11») que cae dentro del período (1 = completo). */
export function parteDelMes(mes: string, desde: Date, hasta: Date): number {
  const ini = new Date(`${mes}-01T00:00:00Z`), fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
  const a = Math.max(ini.getTime(), Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), desde.getUTCDate()));
  const b = Math.min(fin.getTime(), Date.UTC(hasta.getUTCFullYear(), hasta.getUTCMonth(), hasta.getUTCDate()));
  return b < a ? 0 : ((b - a) / 86400000 + 1) / fin.getUTCDate();
}

export async function analisisTransporte(desde: Date, hasta: Date) {
  const dias = diasPeriodo(desde, hasta);
  const [viajes, equipos, unidades, choferes, historial, odoPrevio] = await Promise.all([
    prisma.viaje.findMany({
      where: { fecha: { gte: desde, lte: hasta }, estado: { not: "CANCELADO" } },
      include: { gastos: { where: { anulado: false } }, cargasCombustible: { where: { activo: true } }, cliente: true, chofer: true, origen: true, destino: true, camion: true, acoplado: true, transportista: true },
      orderBy: [{ fecha: "asc" }, { numero: "asc" }],
    }),
    prisma.equipo.findMany({ where: { categoria: { in: ["CAMION", "ACOPLADO"] } } }),
    prisma.unidad.findMany({ where: { activo: true } }),
    prisma.chofer.findMany({ where: { sueldoFijo: { gt: 0 } } }),
    prisma.historialEstadoEquipo.findMany({ where: { equipo: { categoria: "CAMION" }, desde: { lte: hasta }, OR: [{ hasta: null }, { hasta: { gte: desde } }] }, include: { estado: true } }),
    prisma.cargaCombustible.groupBy({ by: ["equipoId"], where: { activo: true, fecha: { lt: desde }, odometro: { not: null } }, _max: { odometro: true } }),
  ]);
  const camiones = equipos.filter((e) => e.categoria === "CAMION");
  const acoplados = equipos.filter((e) => e.categoria === "ACOPLADO");
  const flota = await costosFlota(equipos.map((e) => e.id), desde, hasta);
  const kmInf = await kmInformados(mesIso(desde), mesIso(hasta));
  const costosKm = await prisma.costoKmEstimado.findMany({ where: { desde: { lte: hasta } } }); // FB-155
  const lecturas = await prisma.cargaCombustible.findMany({ where: { activo: true, fecha: { gte: desde, lte: hasta }, odometro: { not: null }, equipoId: { in: camiones.map((c) => c.id) } }, select: { equipoId: true, odometro: true } });

  const comp = new Map<number, ComponentesCamion>();
  const de = (id: number) => { if (!comp.has(id)) comp.set(id, componentesVacios()); return comp.get(id)!; };
  const propios = viajes.filter((v) => v.tipoTransporte !== "CONTRATADO" && v.camionId);

  // 1) Directo de cada viaje (tarifa, fletero, comisión, gastos, combustible imputado)
  const porViaje = new Map(viajes.map((v) => [v.id, { v, r: resultadoViaje(v, v.gastos, v.cargasCombustible.reduce((a, c) => a.add(dec(c.importe)), cero())), sueldo: cero(), flota: cero() }]));
  for (const v of propios) {
    const c = de(v.camionId!);
    // FB-141: igual que el estado de resultados de camiones, los viajes a la propia empresa y los movimientos internos
    // no son ingreso del camión (su costo sí cuenta)
    if (!v.cliente.interno && !v.movimientoInterno) c.ingresos = c.ingresos.add(dec(v.importe));
    c.chofer = c.chofer.add(dec(v.comisionImporte));
    for (const g of v.gastos) {
      if (g.tipo === "PEAJE") c.peajes = c.peajes.add(dec(g.importe));
      else if (g.tipo === "VIATICO") c.viaticos = c.viaticos.add(dec(g.importe));
      else c.gastosViaje = c.gastosViaje.add(dec(g.importe));
    }
  }
  // 2) Sueldos fijos: prorrateados al período y repartidos entre los camiones según los viajes del chofer
  const sueldosSinViajes: { chofer: string; importe: Decimal }[] = [];
  for (const ch of choferes) {
    const sueldo = sueldoProrrateado(ch.sueldoFijo!.toString(), dias);
    const susViajes = propios.filter((v) => v.choferId === ch.id);
    if (!susViajes.length) { sueldosSinViajes.push({ chofer: `${ch.numero} - ${ch.apellido}, ${ch.nombre}`, importe: sueldo }); continue; }
    for (const [vid, parte] of repartir(sueldo, new Map(susViajes.map((v) => [v.id, 1])))) {
      const x = porViaje.get(vid)!;
      x.sueldo = x.sueldo.add(parte);
      de(x.v.camionId!).chofer = de(x.v.camionId!).chofer.add(parte);
    }
  }
  // 3) Costos de flota del tractor y de sus acoplados (según con qué tractor viajó cada acoplado)
  const sumarFlota = (destino: number, f: NonNullable<ReturnType<typeof flota.get>>, factor: Decimal.Value = 1) => {
    const c = de(destino), k = dec(factor);
    c.combustible = c.combustible.add(f.combustible.mul(k).toDecimalPlaces(2));
    c.mantenimiento = c.mantenimiento.add(f.mantenimiento.mul(k).toDecimalPlaces(2));
    c.cubiertas = c.cubiertas.add(f.cubiertas.mul(k).toDecimalPlaces(2));
    c.segurosImpuestos = c.segurosImpuestos.add(f.segurosImpuestos.mul(k).toDecimalPlaces(2));
    c.peajes = c.peajes.add(f.peajes.mul(k).toDecimalPlaces(2));
    c.otros = c.otros.add(f.otros.mul(k).toDecimalPlaces(2));
  };
  for (const t of camiones) { const f = flota.get(t.id); if (f) sumarFlota(t.id, f); }
  let acopladosSinAsignar = cero();
  for (const a of acoplados) {
    const f = flota.get(a.id);
    if (!f) continue;
    const total = f.combustible.add(f.mantenimiento).add(f.cubiertas).add(f.segurosImpuestos).add(f.peajes).add(f.otros);
    if (total.isZero()) continue;
    const pesos = new Map<number, number>();
    for (const v of propios.filter((x) => x.acopladoId === a.id)) pesos.set(v.camionId!, (pesos.get(v.camionId!) ?? 0) + 1);
    if (!pesos.size) { const u = unidades.find((x) => x.acopladoId === a.id); if (u) pesos.set(u.camionId, 1); }
    if (!pesos.size) { acopladosSinAsignar = acopladosSinAsignar.add(total); continue; }
    const suma = [...pesos.values()].reduce((x, y) => x + y, 0);
    for (const [t, p] of pesos) sumarFlota(t, f, new Decimal(p).div(suma));
  }
  // 4) Resultado por camión e indicadores
  const filasCamion = camiones.map((t) => {
    const c = comp.get(t.id) ?? componentesVacios();
    const susViajes = propios.filter((v) => v.camionId === t.id);
    // Km: los informados por mes (GPS, FB-088), según las fechas del filtro: un mes tomado en parte cuenta la parte
    // proporcional a sus días; si el camión no tiene, el odómetro de las cargas
    const kmMeses = Math.round([...kmInf].filter(([k]) => k.startsWith(`${t.id}|`)).reduce((a, [k, v]) => a + v * parteDelMes(k.split("|")[1], desde, hasta), 0));
    const km = kmMeses > 0 ? kmMeses : kmPorOdometro(lecturas.filter((l) => l.equipoId === t.id).map((l) => l.odometro!), odoPrevio.find((o) => o.equipoId === t.id)?._max.odometro ?? null);
    // FB-155: service y cubiertas estimados (km × $/km del mes), igual que en el estado de resultados de camiones
    for (const [tipo, k] of [["SERVICE", "mantenimiento"], ["CUBIERTAS", "cubiertas"]] as const) {
      const est = kmMeses > 0
        ? [...kmInf].filter(([x]) => x.startsWith(`${t.id}|`)).reduce((a, [x, v]) => { const mes = x.split("|")[1]; return a.add(costoKmDelMes(costosKm, new Date(`${mes}-01T00:00:00Z`), tipo).mul(v * parteDelMes(mes, desde, hasta))); }, cero())
        : costoKmDelMes(costosKm, new Date(Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), 1)), tipo).mul(km);
      if (est.gt(0)) c[k] = c[k].add(est.toDecimalPlaces(2));
    }
    const tramos = historial.filter((h) => h.equipoId === t.id).map((h) => ({ desde: h.desde, hasta: h.hasta, cuentaParado: h.estado.cuentaParado }));
    const fin = new Date(Math.min(hasta.getTime() + 86400000, Date.now()));
    const parado = diasParado(tramos, desde, fin);
    const conViaje = new Set(susViajes.map((v) => v.fecha.toISOString().slice(0, 10))).size;
    return { equipo: t, comp: c, km, viajes: susViajes.length, toneladas: susViajes.reduce((a, v) => a.add(dec(v.toneladasDestino ?? v.toneladas)), cero()), ind: indicadoresCamion(c, km, { periodo: dias, parado, conViaje }) };
  }).filter((f) => f.viajes > 0 || !costoTotal(f.comp).isZero() || f.equipo.activo);

  // 5) Costos de flota que no son de un viaje puntual → a los viajes del camión según su facturación
  for (const f of filasCamion) {
    const susViajes = propios.filter((v) => v.camionId === f.equipo.id);
    if (!susViajes.length) continue;
    const directos = susViajes.reduce((a, v) => { const x = porViaje.get(v.id)!; return a.add(x.r.costoTotal).add(x.sueldo); }, cero());
    const indirectos = costoTotal(f.comp).sub(directos);
    for (const [vid, parte] of repartir(indirectos, new Map(susViajes.map((v) => [v.id, Number(v.importe)])))) porViaje.get(vid)!.flota = parte;
  }
  const filasViaje = [...porViaje.values()].map((x) => {
    const costo = x.r.costoTotal.add(x.sueldo).add(x.flota);
    return { ...x, costo, margen: x.r.ingreso.sub(costo), numero: numeroViaje(x.v.numero) };
  });

  // 6) Agrupaciones
  const agrupar = (clave: (x: (typeof filasViaje)[number]) => string | null, nombre: (x: (typeof filasViaje)[number]) => string) => {
    const m = new Map<string, { clave: string; nombre: string; viajes: number; toneladas: Decimal; ingreso: Decimal; costoDirecto: Decimal; costo: Decimal; margen: Decimal }>();
    for (const x of filasViaje) {
      const k = clave(x);
      if (!k) continue;
      const g = m.get(k) ?? { clave: k, nombre: nombre(x), viajes: 0, toneladas: cero(), ingreso: cero(), costoDirecto: cero(), costo: cero(), margen: cero() };
      g.viajes++;
      g.toneladas = g.toneladas.add(dec(x.v.toneladasDestino ?? x.v.toneladas));
      g.ingreso = g.ingreso.add(x.r.ingreso);
      g.costoDirecto = g.costoDirecto.add(x.r.costoTotal);
      g.costo = g.costo.add(x.costo);
      g.margen = g.margen.add(x.margen);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.margen.cmp(a.margen));
  };
  return {
    desde, hasta, dias,
    // Primero los que tuvieron actividad (viajes o costos), de mayor a menor margen
    camiones: filasCamion.sort((a, b) => Number(b.viajes > 0 || !b.ind.costo.isZero()) - Number(a.viajes > 0 || !a.ind.costo.isZero()) || b.ind.margen.cmp(a.ind.margen)),
    viajes: filasViaje,
    clientes: agrupar((x) => String(x.v.clienteId), (x) => x.v.cliente.razonSocial),
    choferes: agrupar((x) => (x.v.choferId ? String(x.v.choferId) : null), (x) => (x.v.chofer ? `${x.v.chofer.numero} - ${x.v.chofer.apellido}, ${x.v.chofer.nombre}` : "—")),
    circuitos: agrupar((x) => `${x.v.origenId}-${x.v.destinoId}`, (x) => `${x.v.origen.nombre} → ${x.v.destino.nombre}`),
    fleteros: agrupar((x) => (x.v.tipoTransporte === "CONTRATADO" && x.v.transportistaId ? String(x.v.transportistaId) : null), (x) => x.v.transportista?.razonSocial ?? "—"),
    sinAsignar: { acoplados: acopladosSinAsignar, sueldos: sueldosSinViajes },
  };
}

export interface LineaResultado { nombre: string; importe: Decimal; href?: string; detalle?: string }
export interface SeccionResultado { titulo: string; ingresos: LineaResultado[]; costos: LineaResultado[]; resultado: Decimal }

/**
 * Estado de resultados del período, por área, sin duplicaciones:
 * - Los fletes de cosecha propia sin facturar son internos (el costo real del camión ya está en Transporte): no suman ingreso.
 * - El transporte de la cosecha no se vuelve a restar en Agricultura (propio: en Transporte; contratado: en Transporte como fletero).
 * - El combustible cargado a labores va en Agricultura y no en Maquinaria.
 */
export async function estadoResultados(desde: Date, hasta: Date) {
  const rango = { gte: desde, lte: hasta };
  const t = await analisisTransporte(desde, hasta);
  const qs = `desde=${desde.toISOString().slice(0, 10)}&hasta=${hasta.toISOString().slice(0, 10)}`;
  const suma = <T,>(xs: T[], f: (x: T) => Decimal.Value | { toString(): string } | null | undefined) => xs.reduce((a, x) => a.add(dec(f(x))), cero());

  // Transporte
  // Internos: cosecha propia sin facturar y los viajes de la propia empresa (Campo Fértil SRL, FB-053): no son ingreso;
  // su costo (camión, chofer, combustible) queda como gasto de movimiento interno dentro de Transporte.
  const internos = t.viajes.filter((x) => (x.v.cliente.interno || x.v.movimientoInterno) && !x.v.facturaId);
  const ingresosFletes = suma(t.viajes, (x) => x.r.ingreso).sub(suma(internos, (x) => x.r.ingreso));
  const contratados = t.viajes.filter((x) => x.v.tipoTransporte === "CONTRATADO");
  const costoCamiones = t.camiones.reduce((a, c) => a.add(c.ind.costo), cero());
  const sueldosSinViajes = t.sinAsignar.sueldos.reduce((a, s) => a.add(s.importe), cero());
  // FB-161: gastos compartidos entre equipos y generales de flota (se cargan una vez, sin equipo propio)
  const compartidos = suma(await prisma.gastoCompartidoFlota.findMany({ where: { activo: true, fecha: rango }, select: { importe: true } }), (g) => g.importe);
  const transporte: SeccionResultado = {
    titulo: "Transporte",
    ingresos: [{ nombre: "Fletes a clientes", importe: ingresosFletes, href: `/rentabilidad?vista=clientes&${qs}`, detalle: internos.length ? `No incluye ${internos.length} flete(s) internos (cosecha propia o de la propia empresa): su costo queda como gasto de movimiento interno` : undefined }],
    costos: [
      { nombre: "Camiones propios (chofer, combustible, peajes, mantenimiento, cubiertas, seguros…)", importe: costoCamiones, href: `/rentabilidad?vista=camiones&${qs}` },
      { nombre: "Fleteros (equipos de terceros) y gastos de sus viajes", importe: suma(contratados, (x) => x.r.costoTotal), href: `/rentabilidad?vista=fleteros&${qs}` },
      ...(t.sinAsignar.acoplados.gt(0) ? [{ nombre: "Acoplados sin tractor asignado", importe: t.sinAsignar.acoplados }] : []),
      ...(sueldosSinViajes.gt(0) ? [{ nombre: "Sueldos de choferes sin viajes en el período", importe: sueldosSinViajes, detalle: t.sinAsignar.sueldos.map((s) => s.chofer).join(", ") }] : []),
      ...(compartidos.gt(0) ? [{ nombre: "Gastos compartidos y generales de flota", importe: compartidos, href: "/rentabilidad-flota/datos#compartidos" }] : []),
    ],
    resultado: cero(),
  };
  // Maquinaria propia (equipos que no son tractores ni acoplados)
  const maquinas = await prisma.equipo.findMany({ where: { categoria: "OTRO" }, select: { id: true } });
  const fm = await costosFlota(maquinas.map((m) => m.id), desde, hasta);
  const maq = [...fm.values()].reduce((a, f) => a.add(f.combustible.sub(f.combustibleLabores)).add(f.mantenimiento).add(f.cubiertas).add(f.segurosImpuestos).add(f.peajes).add(f.otros), cero());
  // Agricultura (por fecha de cada operación)
  const [labores, cargasLabores, gastosAgro, cosechas] = await Promise.all([
    prisma.labor.findMany({ where: { anulada: false, fecha: rango }, select: { costoServicio: true, costoInsumos: true } }),
    prisma.cargaCombustible.findMany({ where: { activo: true, fecha: rango, laborId: { not: null } }, select: { importe: true } }),
    prisma.gastoAgricola.findMany({ where: { anulado: false, fecha: rango }, select: { importe: true } }),
    prisma.cosecha.findMany({ where: { activo: true, fecha: rango }, select: { ingreso: true, toneladas: true } }),
  ]);
  // FB-350: sueldos del personal (sin choferes) por área, de los meses del período
  const sueldos = await costoSueldosPorArea(desde, hasta);
  const lineaSueldo = (area: string, nombre: string) => (sueldos.get(area)?.gt(0) ? [{ nombre, importe: sueldos.get(area)!, href: "/sueldos", detalle: "Remunerativo + no remunerativo + Plus (sin cargas sociales)" }] : []);
  transporte.costos.push(...lineaSueldo("TRANSPORTE", "Sueldos del personal de transporte (sin choferes)"));
  const agricultura: SeccionResultado = {
    titulo: "Agricultura",
    ingresos: [{ nombre: "Cosechas (toneladas × precio)", importe: suma(cosechas, (c) => c.ingreso), href: "/rendimientos", detalle: `${suma(cosechas, (c) => c.toneladas).toDecimalPlaces(2).toString()} t` }],
    costos: [
      { nombre: "Insumos aplicados", importe: suma(labores, (l) => l.costoInsumos), href: "/labores" },
      { nombre: "Labores (contratistas y costo propio)", importe: suma(labores, (l) => l.costoServicio), href: "/labores" },
      { nombre: "Combustible de labores", importe: suma(cargasLabores, (c) => c.importe), href: "/flota/combustible" },
      { nombre: "Gastos agrícolas", importe: suma(gastosAgro, (g) => g.importe), href: "/gastos-agricolas" },
      { nombre: "Maquinaria propia (mantenimiento, cubiertas, gastos y combustible no cargado a labores)", importe: maq, href: "/flota?solapa=equipos" },
      ...lineaSueldo("CAMPO", "Sueldos del personal de campo"),
    ],
    resultado: cero(),
  };
  // Estructura / administración
  const [facturasGasto, movs, centros] = await Promise.all([
    prisma.comprobanteProveedor.findMany({ where: { esGasto: true, estado: "REGISTRADO", fecha: rango }, select: { tipo: true, neto: true, centroCosto: true } }),
    prisma.movimientoTesoreria.findMany({ where: { anulado: false, fecha: rango, tipo: { in: ["GASTO", "INGRESO"] } }, select: { tipo: true, categoria: true, importe: true, centroCosto: true } }),
    prisma.centroCosto.findMany(),
  ]);
  const porCentro = new Map<string, Decimal>();
  const acum = (c: string | null, v: Decimal) => porCentro.set(c ?? "", (porCentro.get(c ?? "") ?? cero()).add(v));
  for (const f of facturasGasto) acum(f.centroCosto, f.tipo === "NOTA_CREDITO" ? dec(f.neto).neg() : dec(f.neto));
  for (const m of movs.filter((x) => x.tipo === "GASTO")) acum(m.centroCosto, dec(m.importe).abs());
  const otrosIngresos = suma(movs.filter((m) => m.tipo === "INGRESO" && ["INTERES", "OTRO"].includes(m.categoria ?? "")), (m) => m.importe);
  const estructura: SeccionResultado = {
    titulo: "Estructura y administración",
    ingresos: otrosIngresos.gt(0) ? [{ nombre: "Otros ingresos (intereses, otros)", importe: otrosIngresos, href: "/tesoreria" }] : [],
    costos: [
      ...[...porCentro.entries()].map(([c, v]) => ({ nombre: centros.find((x) => x.codigo === c)?.nombre ?? (c || "Sin centro de costo"), importe: v, href: "/tesoreria" })),
      ...lineaSueldo("PLANTA", "Sueldos del personal de planta / acopio"),
      ...lineaSueldo("TALLER", "Sueldos del personal de taller"),
      ...lineaSueldo("ADMINISTRACION", "Sueldos de administración"),
      ...lineaSueldo("OTRO", "Sueldos (otros)"),
    ],
    resultado: cero(),
  };
  const secciones = [transporte, agricultura, estructura];
  for (const s of secciones) s.resultado = suma(s.ingresos, (l) => l.importe).sub(suma(s.costos, (l) => l.importe));
  const ingresos = secciones.reduce((a, s) => a.add(suma(s.ingresos, (l) => l.importe)), cero());
  const costos = secciones.reduce((a, s) => a.add(suma(s.costos, (l) => l.importe)), cero());
  return { desde, hasta, secciones, ingresos, costos, resultado: ingresos.sub(costos), internos: suma(internos, (x) => x.r.ingreso), transporte: t };
}

/** Detalle de un camión en el período (trazabilidad: cada componente con sus comprobantes). */
export async function detalleCamion(equipoId: number, desde: Date, hasta: Date) {
  const rango = { gte: desde, lte: hasta };
  const t = await analisisTransporte(desde, hasta);
  const fila = t.camiones.find((c) => c.equipo.id === equipoId) ?? null;
  const [cargas, mants, gastos, inst] = await Promise.all([
    prisma.cargaCombustible.findMany({ where: { equipoId, activo: true, fecha: rango }, orderBy: { fecha: "asc" } }),
    prisma.mantenimiento.findMany({ where: { equipoId, anulado: false, fecha: rango }, orderBy: { fecha: "asc" } }),
    prisma.gastoFlota.findMany({ where: { equipoId, activo: true, fecha: rango }, orderBy: { fecha: "asc" } }),
    prisma.instalacionCubierta.findMany({ where: { equipoId, fechaInstalacion: rango }, include: { cubierta: true } }),
  ]);
  return { fila, viajes: t.viajes.filter((x) => x.v.camionId === equipoId && x.v.tipoTransporte !== "CONTRATADO"), cargas, mants, gastos, inst, dias: t.dias };
}
