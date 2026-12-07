// Consultas compartidas por las pantallas de flota.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { numeroViaje } from "../viajes/calculos";
import { parametroNumero } from "../viajes/consultas";
import { tramosConsumo, resumenConsumo, consumosAnormales, costoKmCubierta } from "./calculos";

const CAT: Record<string, string> = { CAMION: "tractor", ACOPLADO: "acoplado", OTRO: "máquina", MOVILIDAD: "movilidad" };

export async function opcionesCarga() {
  const desde = new Date(Date.now() - 60 * 86400000);
  const [equipos, choferes, proveedores, viajes, labores] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true, categoria: { in: ["CAMION", "OTRO", "MOVILIDAD"] } }, orderBy: [{ categoria: "asc" }, { interno: "asc" }] }),
    prisma.chofer.findMany({ where: { activo: true }, orderBy: { apellido: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: [{ rubro: "asc" }, { razonSocial: "asc" }] }),
    prisma.viaje.findMany({ where: { camionId: { not: null }, fecha: { gte: desde }, estado: { not: "CANCELADO" } }, include: { origen: true, destino: true }, orderBy: { fecha: "desc" } }),
    prisma.labor.findMany({ where: { equipoId: { not: null }, fecha: { gte: desde }, anulada: false }, include: { tipoLabor: true, lote: true, campo: true }, orderBy: { fecha: "desc" } }),
  ]);
  const f = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");
  return {
    equipos: equipos.map((e) => ({ valor: String(e.id), etiqueta: `${e.interno}${e.patente && e.patente !== e.interno ? ` · ${e.patente}` : ""} (${CAT[e.categoria]})`, dominio: e.patente ?? e.interno, categoria: e.categoria, km: e.kilometros, horas: e.horas })),
    choferes: choferes.map((c) => ({ valor: String(c.id), etiqueta: `${c.apellido}, ${c.nombre}` })),
    proveedores: [...proveedores.filter((p) => p.rubro === "COMBUSTIBLE"), ...proveedores.filter((p) => p.rubro !== "COMBUSTIBLE")].map((p) => ({ valor: String(p.id), etiqueta: p.razonSocial })),
    viajes: viajes.map((v) => ({ valor: String(v.id), etiqueta: `${numeroViaje(v.numero)} · ${f(v.fecha)} · ${v.origen.nombre} → ${v.destino.nombre}`, equipo: String(v.camionId) })),
    labores: labores.map((l) => ({ valor: String(l.id), etiqueta: `${f(l.fecha)} · ${l.tipoLabor.nombre} · ${l.lote ? `lote ${l.lote.nombre}` : `campo ${l.campo?.nombre ?? ""}`}`, equipo: String(l.equipoId) })),
  };
}

/** Consumo de todos los equipos con cargas: resumen (tanque lleno a tanque lleno) y tramos anormales. */
/**
 * Consumo por equipo. Filtros opcionales (FB-096): período y equipo. Con período, los tramos por odómetro cuentan si
 * terminan dentro del período (el tanque lleno anterior puede ser previo) y, con km por mes, entran los meses del período.
 */
export async function consumosPorEquipo(f: { desde?: Date | null; hasta?: Date | null; equipoId?: number | null } = {}) {
  const tolerancia = await parametroNumero("CONSUMO_DESVIO_PORC", 15);
  const enRango = (d: Date) => (!f.desde || d >= f.desde) && (!f.hasta || d <= f.hasta);
  const mesEnRango = (d: Date) => (!f.desde || mesDe(d) >= mesDe(f.desde)) && (!f.hasta || mesDe(d) <= mesDe(f.hasta));
  const [todas, kmMes] = await Promise.all([
    prisma.cargaCombustible.findMany({ where: { activo: true, ...(f.equipoId ? { equipoId: f.equipoId } : {}) }, include: { equipo: true }, orderBy: { fecha: "asc" } }),
    prisma.kmMensualEquipo.findMany({ where: f.equipoId ? { equipoId: f.equipoId } : {}, orderBy: { mes: "asc" } }),
  ]);
  const porEquipo = new Map<number, typeof todas>();
  for (const c of todas) porEquipo.set(c.equipoId, [...(porEquipo.get(c.equipoId) ?? []), c]);
  return [...porEquipo.values()].map((completa) => {
    const lista = completa.filter((c) => enRango(c.fecha));
    const tramos = tramosConsumo(completa).filter((t) => enRango(t.fecha));
    const porOdometro = resumenConsumo(tramos);
    // Sin odómetro en las cargas (ej. importadas): consumo con los km por mes informados (GPS, FB-095)
    const porMes = porOdometro ? null : consumoPorKmMensual(completa.filter((c) => mesEnRango(c.fecha)), kmMes.filter((k) => k.equipoId === completa[0].equipoId && mesEnRango(k.mes)), tolerancia);
    return {
      equipo: completa[0].equipo,
      litros: lista.reduce((a, c) => a.add(c.litros.toString()), new Decimal(0)),
      importe: lista.reduce((a, c) => a.add(c.importe.toString()), new Decimal(0)),
      cargas: lista.length,
      resumen: porOdometro ?? porMes?.resumen ?? null,
      origen: porOdometro ? ("odometro" as const) : porMes?.resumen ? ("km_mes" as const) : null,
      anormales: consumosAnormales(tramos, tolerancia),
      mesesAnormales: porMes?.anormales ?? [],
      tolerancia,
    };
  }).filter((c) => c.cargas > 0 || c.resumen).sort((a, b) => (a.equipo.patente ?? a.equipo.interno).localeCompare(b.equipo.patente ?? b.equipo.interno));
}

const mesDe = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Consumo con los km por mes (FB-095): solo los meses que tienen km informados y cargas, todas con litros
 * (una carga sin el dato de litros dejaría el mes por debajo). Se alerta un mes que supera el promedio en más
 * de la tolerancia.
 */
export function consumoPorKmMensual(cargas: { fecha: Date; litros: { toString(): string }; importe: { toString(): string } }[], kmMes: { mes: Date; km: number }[], tolerancia: number) {
  const meses = kmMes.filter((k) => k.km > 0).map((k) => {
    const cs = cargas.filter((c) => mesDe(c.fecha) === mesDe(k.mes));
    const litros = cs.reduce((a, c) => a.add(c.litros.toString()), new Decimal(0));
    const importe = cs.reduce((a, c) => a.add(c.importe.toString()), new Decimal(0));
    return { mes: mesDe(k.mes), km: k.km, litros, importe, completo: cs.length > 0 && cs.every((c) => !new Decimal(c.litros.toString()).isZero()) };
  }).filter((m) => m.completo);
  const km = meses.reduce((a, m) => a + m.km, 0);
  const litros = meses.reduce((a, m) => a.add(m.litros), new Decimal(0));
  const importe = meses.reduce((a, m) => a.add(m.importe), new Decimal(0));
  if (!km || litros.isZero()) return { resumen: null, anormales: [] };
  const resumen = { km, litros, importe, kmPorLitro: new Decimal(km).div(litros).toDecimalPlaces(2), litrosCada100: litros.div(km).mul(100).toDecimalPlaces(2), costoKm: importe.div(km).toDecimalPlaces(2), meses: meses.length };
  const limite = resumen.litrosCada100.mul(1 + tolerancia / 100);
  const anormales = meses.length < 2 ? [] : meses.map((m) => ({ mes: m.mes, litrosCada100: m.litros.div(m.km).mul(100).toDecimalPlaces(2) }))
    .filter((m) => m.litrosCada100.gt(limite)).map((m) => ({ ...m, desvioPorc: m.litrosCada100.div(resumen.litrosCada100).sub(1).mul(100).toDecimalPlaces(1) }));
  return { resumen, anormales };
}

/** Costos de un equipo en un período: combustible, mantenimiento, cubiertas y gastos; costo por km recorrido. */
export async function costosEquipo(equipoId: number, desde: Date, hasta: Date) {
  const rango = { gte: desde, lte: hasta };
  const [cargas, mants, gastos, eventos] = await Promise.all([
    prisma.cargaCombustible.findMany({ where: { equipoId, activo: true, fecha: rango } }),
    prisma.mantenimiento.findMany({ where: { equipoId, anulado: false, fecha: rango } }),
    prisma.gastoFlota.findMany({ where: { equipoId, activo: true, fecha: rango } }),
    // Cubiertas: costo de compra al instalarse por primera vez en el equipo + reparaciones/recapados mientras estaban en él
    prisma.instalacionCubierta.findMany({ where: { equipoId, fechaInstalacion: rango }, include: { cubierta: true } }),
  ]);
  const suma = (xs: { toString(): string }[]) => xs.reduce<Decimal>((a, x) => a.add(x.toString()), new Decimal(0));
  const combustible = suma(cargas.map((c) => c.importe));
  const mantenimiento = suma(mants.map((m) => m.costoTotal));
  const otros = suma(gastos.map((g) => g.importe));
  const primeras = new Map<number, Decimal>();
  for (const i of eventos) {
    const anteriores = await prisma.instalacionCubierta.count({ where: { cubiertaId: i.cubiertaId, id: { lt: i.id } } });
    if (!anteriores) primeras.set(i.cubiertaId, new Decimal(i.cubierta.costoCompra.toString()));
  }
  const cubiertas = [...primeras.values()].reduce((a, x) => a.add(x), new Decimal(0));
  const odos = cargas.map((c) => c.odometro).filter((x): x is number => x !== null);
  const km = odos.length > 1 ? Math.max(...odos) - Math.min(...odos) : 0;
  const total = combustible.add(mantenimiento).add(otros).add(cubiertas);
  return { combustible, mantenimiento, cubiertas, otros, total, km, costoKm: km ? total.div(km).toDecimalPlaces(2) : null, litros: suma(cargas.map((c) => c.litros)) };
}

export { costoKmCubierta };
