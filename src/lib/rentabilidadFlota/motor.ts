// Rentabilidad de flota (FB-161): arma, mes a mes, cada importe del estado de resultados con su origen.
// Cada movimiento se toma UNA vez del módulo que lo registra (viajes, combustible, mantenimiento, cubiertas, gastos de
// flota, gastos compartidos, choferes, amortizaciones/depreciación, ingresos de flota): nada se copia ni se recalcula
// con otra fórmula. Un mes cerrado se lee de su foto (cierre) más los ajustes posteriores.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { cero, costoKmDelMes, dec, kmPorOdometro, repartir } from "../costos/calculos";
import { amortizacionDelMes, limitesMes, mesesEntre } from "../costos/resultadoCamiones";
import { kmInformados } from "../flota/kmMensual";
import { lineasPorCategoria } from "../flota/categoriasGasto";
import { kmDe, numeroViaje } from "../viajes/calculos";
import {
  claveConjunto, depreciacionDelMes, diasSuperpuestos, indicadoresVacios, lineaGastoFlota, lineaGastoViaje, repartirGasto, retornoDe,
  tieneDepreciacion, NOMBRE_CRITERIO, type CriterioReparto, type EstadoRetorno, type IndicadoresEquipo, type ItemRF, type LineaRF, type MotivoParada, type TipoViaje,
} from "./calculos";

/** Un viaje devengado del mes, con lo necesario para la vista por viaje (circuito ida + retorno). */
export interface ViajeRF {
  id: number; numero: number; fecha: string; camionId: number; acopladoId: number | null; choferId: number | null; clienteId: number;
  cliente: string; chofer: string | null; origen: string; destino: string; zonaId: number | null; tipo: TipoViaje;
  idaId: number | null; retorno: EstadoRetorno | null; retornoId: number | null;
  km: number; kmCargados: number; kmVacios: number; kmVacioRegreso: number;
  ingreso: string; comision: string; peajes: string; viaticos: string; otros: string; combustibleImputado: string;
  costoKmCombustible: string; // $/km de combustible no imputado del camión en el mes (para estimar)
}
export interface MesFlota {
  version: 1;
  mes: string;
  items: ItemRF[];
  equipos: Record<string, IndicadoresEquipo>;
  viajes: ViajeRF[];
  pesosConjunto: Record<string, Record<string, number>>; // «mes|equipoId» → conjunto → días (o viajes)
  noDevengados: number; // viajes del mes sin finalizar (no entran)
  cerrado?: boolean;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const nv = numeroViaje;
const nch = (c: { numero?: number; apellido: string; nombre: string } | null | undefined) => (c ? `${c.numero ? `${c.numero} - ` : ""}${c.apellido}, ${c.nombre}` : null);

/** % del ingreso de cada viaje que se asigna al acoplado (parámetro; 0 = todo al tractor). */
export async function porcentajeIngresoAcoplado(): Promise<Decimal> {
  const p = await prisma.parametro.findUnique({ where: { clave: "RENTAB_PORC_INGRESO_ACOPLADO" } });
  const v = dec(p?.valor?.replace(",", ".") || 0);
  return v.isNaN() || v.lt(0) ? cero() : Decimal.min(v, 100);
}

/** Calcula el mes «en vivo» desde los movimientos. */
export async function mesFlotaEnVivo(mes: string): Promise<MesFlota> {
  const { ini, fin } = limitesMes(mes);
  const rango = { gte: ini, lte: fin };
  const ahora = new Date();
  const [lineasCat, pctAcop] = await Promise.all([lineasPorCategoria(), porcentajeIngresoAcoplado()]);
  const [equipos, unidades, choferes, viajesMes, noDevengados, ajustes, cargas, previas, mants, gastos, compartidos, amort, costosKm, ingresos, historial, asignaciones, inst, eventos] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: { in: ["CAMION", "ACOPLADO"] } }, select: { id: true, categoria: true, patente: true, interno: true, choferHabitualId: true, valorAsegurado: true, fechaIncorporacion: true, valorAdquisicion: true, valorResidual: true, vidaUtilMeses: true, fechaBaja: true, activo: true } }),
    prisma.unidad.findMany({ where: { activo: true }, select: { camionId: true, acopladoId: true, choferId: true } }),
    prisma.chofer.findMany({ where: { sueldoFijo: { gt: 0 } }, select: { id: true, numero: true, apellido: true, nombre: true, sueldoFijo: true } }),
    // Devengado: el viaje se hizo (finalizado, o ya facturado o liquidado). Solo equipos propios.
    prisma.viaje.findMany({
      where: { fecha: rango, estado: { not: "CANCELADO" }, tipoTransporte: { not: "CONTRATADO" }, camionId: { not: null }, OR: [{ estado: "FINALIZADO" }, { facturaId: { not: null } }, { liquidacionId: { not: null } }] },
      include: {
        cliente: { select: { razonSocial: true, interno: true } }, chofer: { select: { numero: true, apellido: true, nombre: true } },
        origen: { select: { nombre: true } }, destino: { select: { nombre: true, zonaId: true } },
        gastos: { where: { anulado: false } }, cargasCombustible: { where: { activo: true, laborId: null } },
        viajeRetorno: { select: { id: true, kmVacios: true, estado: true, facturaId: true, liquidacionId: true } },
      },
      orderBy: [{ fecha: "asc" }, { numero: "asc" }],
    }),
    prisma.viaje.count({ where: { fecha: rango, estado: { notIn: ["CANCELADO", "FINALIZADO"] }, tipoTransporte: { not: "CONTRATADO" }, camionId: { not: null }, facturaId: null, liquidacionId: null } }),
    prisma.ajusteChofer.findMany({ where: { anulado: false, fecha: rango, imputacion: { in: ["LIQUIDACION", "GASTO_VIAJE"] } }, select: { id: true, numero: true, choferId: true, tipo: true, importe: true, imputacion: true, fecha: true, concepto: true, chofer: { select: { numero: true, apellido: true, nombre: true } } } }),
    prisma.cargaCombustible.findMany({ where: { activo: true, fecha: rango, laborId: null }, select: { id: true, equipoId: true, viajeId: true, litros: true, importe: true, odometro: true, fecha: true, comprobante: true } }),
    prisma.cargaCombustible.groupBy({ by: ["equipoId"], where: { activo: true, fecha: { lt: ini }, odometro: { not: null } }, _max: { odometro: true } }),
    prisma.mantenimiento.findMany({ where: { anulado: false, fecha: rango }, select: { id: true, equipoId: true, fecha: true, tipo: true, servicio: true, costoTotal: true } }),
    prisma.gastoFlota.findMany({ where: { activo: true, fecha: rango }, select: { id: true, equipoId: true, categoria: true, importe: true, fecha: true, descripcion: true, categoriaDef: { select: { nombre: true } } } }),
    prisma.gastoCompartidoFlota.findMany({ where: { activo: true, fecha: rango }, include: { equipos: true, categoriaDef: { select: { nombre: true } } } }),
    prisma.amortizacionCamion.findMany({ where: { desde: { lte: fin } } }),
    prisma.costoKmEstimado.findMany({ where: { desde: { lte: fin } } }),
    prisma.ingresoFlota.findMany({ where: { activo: true, fecha: rango }, include: { cliente: { select: { razonSocial: true } } } }),
    prisma.historialEstadoEquipo.findMany({ where: { desde: { lte: new Date(fin.getTime() + 86400000) }, OR: [{ hasta: null }, { hasta: { gte: ini } }] }, include: { estado: { select: { cuentaParado: true, motivoParada: true } } } }),
    prisma.asignacionEquipo.findMany({ where: { activo: true, desde: { lte: fin }, OR: [{ hasta: null }, { hasta: { gte: ini } }] } }),
    prisma.instalacionCubierta.findMany({ where: { fechaInstalacion: rango }, include: { cubierta: { select: { codigo: true, costoCompra: true } } } }),
    prisma.eventoCubierta.findMany({ where: { tipo: { in: ["REPARACION", "RECAPADO", "VUELTA_STOCK"] }, costo: { gt: 0 }, fecha: rango }, include: { cubierta: { select: { codigo: true } } } }),
  ]);
  const ids = new Set(equipos.map((e) => e.id));
  const esCamion = new Set(equipos.filter((e) => e.categoria === "CAMION").map((e) => e.id));
  const nombre = new Map(equipos.map((e) => [e.id, e.patente ?? e.interno]));
  const items: ItemRF[] = [];
  const add = (i: Omit<ItemRF, "mes">) => { if (!dec(i.importe).isZero()) items.push({ mes, ...i }); };

  // ── Viajes: ingresos, comisión y gastos (cada uno con su conjunto, chofer y cliente) ──
  const viajes: ViajeRF[] = [];
  const viajesPorChofer = new Map<number, Map<number, number>>(); // chofer → camión → viajes
  for (const v of viajesMes) {
    const interno = v.cliente.interno || v.movimientoInterno;
    const esRetorno = v.viajeIdaId !== null;
    const tipo: TipoViaje = interno ? "INTERNO" : esRetorno ? "RETORNO" : "IDA";
    const meta = { viajeId: v.id, camionId: v.camionId, acopladoId: v.acopladoId, choferId: v.choferId, clienteId: v.clienteId, zonaId: v.destino.zonaId, tipoViaje: tipo, fecha: iso(v.fecha) };
    const desc = `${nv(v.numero)} · ${v.cliente.razonSocial} · ${v.origen.nombre} → ${v.destino.nombre}`;
    // FB-243: lo interno también es ingreso de la flota (a su tarifa), en su propio renglón «Movimiento interno»
    const lineaIng: LineaRF = interno ? "movimientoInterno" : esRetorno ? "retornos" : "fletes";
    {
      const total = dec(v.importe);
      const acop = v.acopladoId && pctAcop.gt(0) ? total.mul(pctAcop).div(100).toDecimalPlaces(2) : cero();
      add({ ...meta, linea: lineaIng, equipoId: v.camionId!, importe: total.sub(acop).toString(), concepto: `${interno ? "Movimiento interno" : "Flete"} ${desc}`, origen: "viaje", origenId: v.id, reparto: acop.gt(0) ? `${Decimal.sub(100, pctAcop).toString()} % del flete (resto al acoplado)` : null });
      if (acop.gt(0)) add({ ...meta, linea: lineaIng, equipoId: v.acopladoId!, importe: acop.toString(), concepto: `${interno ? "Movimiento interno" : "Flete"} ${desc}`, origen: "viaje", origenId: v.id, reparto: `${pctAcop.toString()} % del flete al acoplado` });
    }
    add({ ...meta, linea: "comisiones", equipoId: v.camionId!, importe: dec(v.comisionImporte).toString(), concepto: `Comisión ${desc} · ${nch(v.chofer) ?? "sin chofer"}`, origen: "viaje", origenId: v.id });
    for (const g of v.gastos) add({ ...meta, linea: lineaGastoViaje(g.tipo, esRetorno), equipoId: v.camionId!, importe: dec(g.importe).toString(), concepto: `Gasto ${g.tipo.toLowerCase().replace("_", " ")} ${nv(v.numero)}${g.descripcion ? ` · ${g.descripcion}` : ""}`, origen: "gasto_viaje", origenId: g.id, fecha: iso(g.fecha) ?? meta.fecha });
    if (v.choferId) { const m = viajesPorChofer.get(v.choferId) ?? new Map<number, number>(); m.set(v.camionId!, (m.get(v.camionId!) ?? 0) + 1); viajesPorChofer.set(v.choferId, m); }
    const k = kmDe(v);
    const retDevengado = v.viajeRetorno && v.viajeRetorno.estado !== "CANCELADO" && (v.viajeRetorno.estado === "FINALIZADO" || v.viajeRetorno.facturaId || v.viajeRetorno.liquidacionId) ? v.viajeRetorno : null;
    const ret = esRetorno ? null : retornoDe({ retornoEstado: v.retornoEstado, kmVaciosRegreso: v.kmVaciosRegreso, kmIda: k.total }, retDevengado);
    const suma = (tipos: string[], incluir = true) => v.gastos.filter((g) => tipos.includes(g.tipo) === incluir).reduce((a, g) => a.add(dec(g.importe)), cero());
    viajes.push({
      id: v.id, numero: v.numero, fecha: iso(v.fecha)!, camionId: v.camionId!, acopladoId: v.acopladoId, choferId: v.choferId, clienteId: v.clienteId,
      cliente: v.cliente.razonSocial, chofer: nch(v.chofer), origen: v.origen.nombre, destino: v.destino.nombre, zonaId: v.destino.zonaId, tipo,
      idaId: v.viajeIdaId, retorno: ret?.estado ?? null, retornoId: retDevengado?.id ?? null,
      km: k.total, kmCargados: k.cargados, kmVacios: k.vacios, kmVacioRegreso: ret?.kmVacioRegreso ?? 0,
      ingreso: dec(v.importe).toString(), comision: dec(v.comisionImporte).toString(),
      peajes: suma(["PEAJE"]).toString(), viaticos: suma(["VIATICO"]).toString(), otros: suma(["PEAJE", "VIATICO"], false).toString(),
      combustibleImputado: v.cargasCombustible.reduce((a, c) => a.add(dec(c.importe)), cero()).toString(), costoKmCombustible: "0",
    });
  }

  // Tractor al que va lo que no tiene viaje de un chofer: el de su equipo (unidad) o el que tiene como habitual
  const camionDeChofer = (choferId: number) => unidades.find((u) => u.choferId === choferId)?.camionId ?? equipos.find((e) => e.choferHabitualId === choferId && esCamion.has(e.id))?.id ?? null;
  const porViajesDelChofer = (choferId: number, total: Decimal, alta: (equipoId: number | null, parte: Decimal, reparto: string | null) => void) => {
    const pesos = viajesPorChofer.get(choferId);
    if (pesos?.size) {
      const n = [...pesos.values()].reduce((a, b) => a + b, 0);
      for (const [t, parte] of repartir(total, pesos)) alta(t, parte, pesos.size > 1 ? `según sus viajes del mes: ${pesos.get(t)} de ${n}` : null);
      return;
    }
    const t = camionDeChofer(choferId);
    alta(t, total, t ? "sin viajes en el mes: a su tractor habitual" : "sin viajes ni tractor habitual: general de flota");
  };
  // ── Sueldos fijos de choferes (mes completo) ──
  for (const ch of choferes)
    porViajesDelChofer(ch.id, dec(ch.sueldoFijo), (t, parte, reparto) => add({ linea: "sueldos", equipoId: t, importe: parte.toString(), concepto: `Sueldo fijo de ${nch(ch)}`, origen: "sueldo", origenId: ch.id, fecha: null, viajeId: null, choferId: ch.id, reparto }));
  // ── Ajustes de choferes que van al resultado (a favor suma costo, en contra lo resta) ──
  for (const a of ajustes) {
    const v = a.tipo === "A_FAVOR" ? dec(a.importe) : dec(a.importe).neg();
    porViajesDelChofer(a.choferId, v, (t, parte, reparto) => add({
      linea: a.imputacion === "LIQUIDACION" ? "comisiones" : "otrosVariables", equipoId: t, importe: parte.toString(),
      concepto: `Ajuste AJ-${String(a.numero).padStart(5, "0")} ${a.tipo === "A_FAVOR" ? "a favor" : "en contra"} de ${nch(a.chofer)} · ${a.concepto}`,
      origen: "ajuste_chofer", origenId: a.id, fecha: iso(a.fecha), viajeId: null, choferId: a.choferId, reparto,
    }));
  }
  // ── Combustible (cargas reales; las imputadas a un viaje quedan con su viaje) ──
  const viajePorId = new Map(viajesMes.map((v) => [v.id, v]));
  for (const c of cargas) {
    if (!ids.has(c.equipoId)) continue;
    const v = c.viajeId ? viajePorId.get(c.viajeId) : undefined;
    add({
      linea: "combustible", equipoId: c.equipoId, importe: dec(c.importe).toString(), concepto: `Carga de ${dec(c.litros).toString()} l${c.comprobante ? ` · ${c.comprobante}` : ""}${v ? ` · ${nv(v.numero)}` : ""}`,
      origen: "combustible", origenId: c.id, fecha: iso(c.fecha), viajeId: v ? v.id : null,
      ...(v ? { camionId: v.camionId, acopladoId: v.acopladoId, choferId: v.choferId, clienteId: v.clienteId, zonaId: v.destino.zonaId, tipoViaje: viajes.find((x) => x.id === v.id)!.tipo } : {}),
    });
  }
  // ── Mantenimiento y cubiertas ──
  for (const m of mants) if (ids.has(m.equipoId)) add({ linea: "mantenimiento", equipoId: m.equipoId, importe: dec(m.costoTotal).toString(), concepto: `${m.tipo === "PREVENTIVO" ? "Preventivo" : "Correctivo"} · ${m.servicio}`, origen: "mantenimiento", origenId: m.id, fecha: iso(m.fecha), viajeId: null });
  const primeras = inst.length ? await prisma.instalacionCubierta.groupBy({ by: ["cubiertaId"], where: { cubiertaId: { in: inst.map((i) => i.cubiertaId) } }, _min: { id: true } }) : [];
  const primeraId = new Map(primeras.map((p) => [p.cubiertaId, p._min.id]));
  for (const i of inst) if (ids.has(i.equipoId) && primeraId.get(i.cubiertaId) === i.id) add({ linea: "cubiertas", equipoId: i.equipoId, importe: dec(i.cubierta.costoCompra).toString(), concepto: `Cubierta ${i.cubierta.codigo} (compra, al instalarla en ${i.posicion})`, origen: "cubierta", origenId: i.id, fecha: iso(i.fechaInstalacion), viajeId: null });
  if (eventos.length) {
    const hist = await prisma.instalacionCubierta.findMany({ where: { cubiertaId: { in: eventos.map((e) => e.cubiertaId) } }, orderBy: { fechaInstalacion: "asc" } });
    for (const e of eventos) {
      const ult = hist.filter((i) => i.cubiertaId === e.cubiertaId && i.fechaInstalacion <= e.fecha).at(-1);
      if (ult && ids.has(ult.equipoId)) add({ linea: "cubiertas", equipoId: ult.equipoId, importe: dec(e.costo).toString(), concepto: `Cubierta ${e.cubierta.codigo}: ${e.tipo.toLowerCase().replace("_", " ")}${e.detalle ? ` · ${e.detalle}` : ""}`, origen: "cubierta", origenId: e.id, fecha: iso(e.fecha), viajeId: null });
    }
  }
  // ── Gastos de flota del equipo (directos) ──
  for (const g of gastos) if (ids.has(g.equipoId)) add({ linea: lineaGastoFlota(g.categoria, g.categoriaDef?.nombre, lineasCat.get(g.categoria)), equipoId: g.equipoId, importe: dec(g.importe).toString(), concepto: `${g.categoriaDef?.nombre ?? g.categoria} · ${g.descripcion}`, origen: "gasto_flota", origenId: g.id, fecha: iso(g.fecha), viajeId: null });
  // ── Ingresos de flota (servicios adicionales y otros) ──
  for (const x of ingresos) if (ids.has(x.equipoId)) add({ linea: x.tipo === "OTRO" ? "otrosIngresos" : "serviciosAdicionales", equipoId: x.equipoId, importe: dec(x.importe).toString(), concepto: `${x.descripcion}${x.cliente ? ` · ${x.cliente.razonSocial}` : ""}`, origen: "ingreso_flota", origenId: x.id, fecha: iso(x.fecha), viajeId: x.viajeId, clienteId: x.clienteId });

  // ── Indicadores por equipo (km, litros, viajes, retornos, días) ──
  const informados = await kmInformados(mes, mes);
  const ind = new Map<number, IndicadoresEquipo>(equipos.map((e) => [e.id, indicadoresVacios()]));
  const finVentana = new Date(Math.max(ini.getTime(), Math.min(fin.getTime() + 86400000, ahora.getTime()))); // hasta hoy
  for (const e of equipos) {
    const x = ind.get(e.id)!;
    const mios = viajes.filter((v) => (esCamion.has(e.id) ? v.camionId : v.acopladoId) === e.id);
    const kmViajes = mios.reduce((a, v) => a + v.km + v.kmVacioRegreso, 0);
    const cs = cargas.filter((c) => c.equipoId === e.id);
    const odo = esCamion.has(e.id) ? kmPorOdometro(cs.filter((c) => c.odometro !== null).map((c) => c.odometro!), previas.find((p) => p.equipoId === e.id)?._max.odometro ?? null) : 0;
    x.km = informados.get(`${e.id}|${mes}`) ?? (odo || kmViajes);
    x.kmCargados = mios.reduce((a, v) => a + v.kmCargados, 0);
    x.litros = cs.reduce((a, c) => a + Number(c.litros), 0);
    x.viajes = mios.length;
    for (const v of mios) {
      if (v.retorno === "VACIO" || v.retorno === "SIN_RETORNO") x.viajesSinRetorno++;
      if (v.retorno === "CARGADO") x.retornosCargados++;
      if (v.retorno === "PARCIAL") x.retornosParciales++;
      if (v.retorno === "VACIO") x.retornosVacios++;
    }
    // Días: del mes (hasta hoy), con viaje, y parados por motivo según el historial de estados del equipo
    const alta = e.fechaIncorporacion && e.fechaIncorporacion > ini ? e.fechaIncorporacion : ini;
    const finEq = e.fechaBaja && e.fechaBaja < finVentana ? new Date(e.fechaBaja.getTime() + 86400000) : finVentana;
    x.diasPeriodo = Math.max(0, Math.round((finEq.getTime() - alta.getTime()) / 86400000 * 10) / 10);
    x.diasTrabajando = new Set(mios.map((v) => v.fecha)).size;
    for (const h of historial.filter((h) => h.equipoId === e.id && h.estado.cuentaParado)) {
      const a = Math.max(h.desde.getTime(), alta.getTime()), b = Math.min((h.hasta ?? finEq).getTime(), finEq.getTime());
      if (b > a) { const m = (h.estado.motivoParada ?? "OTRO") as MotivoParada; x.parado[m] = Math.round((x.parado[m] + (b - a) / 86400000) * 10) / 10; }
    }
  }
  // $/km de combustible no imputado de cada tractor (para estimar el de cada viaje en la vista por viaje)
  for (const t of esCamion) {
    const sinViaje = cargas.filter((c) => c.equipoId === t && !c.viajeId).reduce((a, c) => a.add(dec(c.importe)), cero());
    const mios = viajes.filter((v) => v.camionId === t);
    const base = Math.max(ind.get(t)!.km, mios.reduce((a, v) => a + v.km + v.kmVacioRegreso, 0));
    if (base > 0 && sinViaje.gt(0)) for (const v of mios) v.costoKmCombustible = sinViaje.div(base).toDecimalPlaces(4).toString();
  }

  // ── Gastos compartidos (se reparten al consultar) y generales de flota ──
  for (const g of compartidos) {
    const cat = g.categoriaDef?.nombre ?? g.categoria;
    const linea = lineaGastoFlota(g.categoria, g.categoriaDef?.nombre, lineasCat.get(g.categoria));
    const num = `GC-${String(g.id).padStart(5, "0")}`;
    if (g.alcance === "GENERAL" || !g.equipos.length) { add({ linea, equipoId: null, importe: dec(g.importe).toString(), concepto: `${num} ${cat} · ${g.descripcion}`, origen: "gasto_compartido", origenId: g.id, fecha: iso(g.fecha), viajeId: null, reparto: "general de flota (no se reparte)" }); continue; }
    const criterio = (g.criterio ?? "IGUALES") as CriterioReparto;
    const bases = new Map(g.equipos.map((x) => { const i = ind.get(x.equipoId) ?? indicadoresVacios(); const eq = equipos.find((e) => e.id === x.equipoId); return [x.equipoId, { km: i.km, viajes: i.viajes, dias: i.diasTrabajando, valorAsegurado: Number(eq?.valorAsegurado ?? 0), porcentaje: Number(x.porcentaje ?? 0) }]; }));
    const r = repartirGasto(g.importe.toString(), criterio, bases);
    const totalPeso = [...r.pesos.values()].reduce((a, b) => a + b, 0);
    for (const [eqId, parte] of r.partes) add({
      linea, equipoId: eqId, importe: parte.toString(), concepto: `${num} ${cat} · ${g.descripcion} (compartido, total $ ${Number(g.importe).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`, origen: "gasto_compartido", origenId: g.id, fecha: iso(g.fecha), viajeId: null,
      reparto: r.igualesPorFaltaDeBase ? `${NOMBRE_CRITERIO[criterio]}: sin datos en el mes, partes iguales` : criterio === "IGUALES" ? `partes iguales entre ${r.partes.size}` : `${NOMBRE_CRITERIO[criterio]}: ${r.pesos.get(eqId)!.toLocaleString("es-AR")} de ${totalPeso.toLocaleString("es-AR")}`,
    });
  }
  // ── Depreciación (lineal con los datos del equipo) o, si no están cargados, la amortización manual ──
  for (const e of equipos) {
    if (tieneDepreciacion(e)) {
      const d = depreciacionDelMes(e, mes);
      add({ linea: "depreciacion", equipoId: e.id, importe: d.toString(), concepto: `Depreciación lineal (${dec(e.valorAdquisicion).toFixed(0)} − residual ${dec(e.valorResidual).toFixed(0)}) / ${e.vidaUtilMeses} meses`, origen: "depreciacion", origenId: e.id, fecha: null, viajeId: null });
    } else if (!e.fechaBaja || e.fechaBaja >= ini) {
      const v = amortizacionDelMes(amort.filter((a) => a.equipoId === e.id), ini);
      add({ linea: "depreciacion", equipoId: e.id, importe: v.toString(), concepto: "Amortización mensual cargada a mano", origen: "amortizacion", origenId: e.id, fecha: null, viajeId: null });
    }
  }
  // ── Service y cubiertas estimados por km (hasta tener el dato real, FB-155) ──
  for (const [tipo, linea, txt] of [["SERVICE", "mantenimiento", "Service"], ["CUBIERTAS", "cubiertas", "Cubiertas"]] as const) {
    const ck = costoKmDelMes(costosKm, ini, tipo);
    if (ck.gt(0)) for (const t of esCamion) {
      const km = ind.get(t)!.km;
      if (km > 0) add({ linea, equipoId: t, importe: ck.mul(km).toDecimalPlaces(2).toString(), concepto: `${txt} estimado: ${km.toLocaleString("es-AR")} km × $ ${ck.toString()}/km`, origen: "estimado_km", origenId: null, fecha: null, viajeId: null, estimado: true });
    }
  }

  // ── Pesos para llevar los importes de cada equipo a sus conjuntos: días de asociación del mes; si no hay, viajes juntos ──
  const pesosConjunto: Record<string, Record<string, number>> = {};
  for (const e of equipos) {
    const p: Record<string, number> = {};
    const camion = esCamion.has(e.id);
    for (const a of asignaciones.filter((a) => (camion ? a.camionId : a.acopladoId) === e.id)) {
      const d = diasSuperpuestos(a.desde, a.hasta, ini, fin);
      if (d > 0) { const k = claveConjunto(a.camionId, a.acopladoId); p[k] = (p[k] ?? 0) + d; }
    }
    if (!Object.keys(p).length) for (const v of viajes.filter((v) => (camion ? v.camionId : v.acopladoId) === e.id)) { const k = claveConjunto(v.camionId, v.acopladoId); p[k] = (p[k] ?? 0) + 1; }
    if (Object.keys(p).length) pesosConjunto[`${mes}|${e.id}`] = p;
  }
  return { version: 1, mes, items, equipos: Object.fromEntries([...ind].map(([k, v]) => [String(k), v])), viajes, pesosConjunto, noDevengados };
}

/** Los ajustes posteriores al cierre de un mes, como importes trazables. */
async function ajustesDelMes(mes: string): Promise<ItemRF[]> {
  const aj = await prisma.ajusteRentabilidad.findMany({ where: { mes, anulado: false }, orderBy: { id: "asc" } });
  return aj.map((a) => ({ mes, linea: a.linea as LineaRF, equipoId: a.equipoId, importe: dec(a.importe).toString(), concepto: `Ajuste posterior al cierre AR-${String(a.id).padStart(5, "0")}: ${a.motivo}`, origen: "ajuste", origenId: a.id, fecha: iso(a.creadoEn), viajeId: null }));
}

/** Un mes: si está cerrado, su foto + los ajustes posteriores; si no, en vivo. */
export async function mesFlota(mes: string): Promise<MesFlota> {
  const c = await prisma.cierreRentabilidad.findUnique({ where: { mes } });
  if (!c) return mesFlotaEnVivo(mes);
  const foto = c.datos as unknown as MesFlota;
  return { ...foto, items: [...foto.items, ...(await ajustesDelMes(mes))], cerrado: true };
}

export async function periodoFlota(desde: string, hasta: string): Promise<MesFlota[]> {
  const res: MesFlota[] = [];
  for (const m of mesesEntre(desde, hasta)) res.push(await mesFlota(m));
  return res;
}

/** Nombres de tractores y acoplados (dominio e interno) y la unidad actual. */
export async function equiposFlota() {
  const eqs = await prisma.equipo.findMany({ where: { categoria: { in: ["CAMION", "ACOPLADO"] } }, orderBy: [{ activo: "desc" }, { interno: "asc" }], select: { id: true, categoria: true, interno: true, patente: true, activo: true, fechaBaja: true } });
  return eqs.map((e) => ({ ...e, nombre: `${e.patente ?? e.interno}${e.patente ? ` (${e.interno})` : ""}${e.fechaBaja ? " · de baja" : !e.activo ? " · inactivo" : ""}` }));
}
