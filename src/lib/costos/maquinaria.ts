// Costo de la maquinaria propia por hectárea trabajada en una campaña (se suma al costo de cada lote).
import { Decimal } from "decimal.js";
import { prisma } from "../db";

/**
 * Costo del equipo en el período de la campaña (mantenimiento, cubiertas instaladas, gastos de flota y combustible
 * NO cargado a labores —el cargado a una labor ya está en esa labor—) dividido las hectáreas que hizo en la campaña.
 * El período es el de la campaña (fecha de inicio y fin) o, si no está cargado, el de las labores del equipo.
 */
export async function costoMaquinaPorHa(equipoId: number, campaniaId: number, cache: Map<string, Decimal> = new Map()): Promise<Decimal> {
  const clave = `${equipoId}:${campaniaId}`;
  if (cache.has(clave)) return cache.get(clave)!;
  const [campania, labores] = await Promise.all([
    prisma.campania.findUnique({ where: { id: campaniaId } }),
    prisma.labor.findMany({ where: { equipoId, campaniaId, anulada: false, contratistaId: null }, select: { fecha: true, hectareas: true } }),
  ]);
  const ha = labores.reduce((a, l) => a.add(l.hectareas.toString()), new Decimal(0));
  if (ha.isZero()) { cache.set(clave, new Decimal(0)); return new Decimal(0); }
  const fechas = labores.map((l) => l.fecha.getTime());
  const desde = campania?.fechaInicio ?? new Date(Math.min(...fechas));
  const hasta = campania?.fechaFin ?? new Date(Math.max(...fechas));
  const rango = { gte: desde, lte: hasta };
  const [cargas, mants, gastos, inst] = await Promise.all([
    prisma.cargaCombustible.aggregate({ where: { equipoId, activo: true, fecha: rango, laborId: null }, _sum: { importe: true } }),
    prisma.mantenimiento.aggregate({ where: { equipoId, anulado: false, fecha: rango }, _sum: { costoTotal: true } }),
    prisma.gastoFlota.aggregate({ where: { equipoId, activo: true, fecha: rango }, _sum: { importe: true } }),
    prisma.instalacionCubierta.findMany({ where: { equipoId, fechaInstalacion: rango }, include: { cubierta: true } }),
  ]);
  const total = new Decimal(cargas._sum.importe?.toString() ?? 0).add(mants._sum.costoTotal?.toString() ?? 0).add(gastos._sum.importe?.toString() ?? 0).add(inst.reduce((a, i) => a.add(i.cubierta.costoCompra.toString()), new Decimal(0)));
  const porHa = total.div(ha);
  cache.set(clave, porHa);
  return porHa;
}
