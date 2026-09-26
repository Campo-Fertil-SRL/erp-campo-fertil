// Stock por artículo y depósito. El saldo solo cambia a través de movimientos (inmutables).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { randomUUID } from "node:crypto";
import { costoPromedio } from "./calculos";

const d = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);

async function saldo(tx: Tx, articuloId: number, depositoId: number) {
  return tx.stockArticulo.upsert({ where: { articuloId_depositoId: { articuloId, depositoId } }, update: {}, create: { articuloId, depositoId } });
}

export interface Ingreso {
  articuloId: number;
  depositoId: number;
  cantidad: string;
  costoUnitario: string;
  fecha: Date;
  proveedorId?: number | null;
  loteProveedor?: string | null;
  vencimiento?: Date | null;
  comprobante?: string | null;
  observaciones?: string | null;
  recepcionId?: number | null;
  esDemo?: boolean;
}

export async function ingresarStockTx(tx: Tx, i: Ingreso, usuarioId: number) {
  if (d(i.cantidad).lte(0)) throw new Error("La cantidad debe ser mayor a cero");
  if (d(i.costoUnitario).isNegative()) throw new Error("El costo no puede ser negativo");
  const art = await tx.articulo.findFirst({ where: { id: i.articuloId, activo: true } });
  if (!art) throw new Error("Artículo inválido o inactivo");
  if (art.tipo === "CUBIERTA") throw new Error("Las cubiertas se dan de alta una por una en Cubiertas (o al recibir una orden de compra)");
  if (!(await tx.deposito.findFirst({ where: { id: i.depositoId, activo: true } }))) throw new Error("Depósito inválido");
  const s = await saldo(tx, i.articuloId, i.depositoId);
  const nuevoCosto = costoPromedio(s.cantidad.toString(), s.costoPromedio.toString(), i.cantidad, i.costoUnitario);
  await tx.stockArticulo.update({
    where: { articuloId_depositoId: { articuloId: i.articuloId, depositoId: i.depositoId } },
    data: { cantidad: { increment: i.cantidad }, costoPromedio: nuevoCosto.toString() },
  });
  const mov = await tx.movimientoStock.create({
    data: {
      fecha: i.fecha, tipo: "INGRESO", articuloId: i.articuloId, depositoId: i.depositoId, cantidad: i.cantidad, costoUnitario: i.costoUnitario,
      costoTotal: d(i.cantidad).mul(d(i.costoUnitario)).toDecimalPlaces(2).toString(), proveedorId: i.proveedorId ?? null, loteProveedor: i.loteProveedor ?? null,
      vencimiento: i.vencimiento ?? null, comprobante: i.comprobante ?? null, observaciones: i.observaciones ?? null, recepcionId: i.recepcionId ?? null, usuarioId, esDemo: i.esDemo ?? false,
    },
  });
  await auditar({ usuarioId, operacion: "INGRESO_STOCK", modulo: "stock", registroId: mov.id, despues: { articulo: art.nombre, cantidad: i.cantidad, costoUnitario: i.costoUnitario } }, tx);
  return mov;
}

export const ingresarStock = (i: Ingreso, usuarioId: number) => prisma.$transaction((tx) => ingresarStockTx(tx, i, usuarioId));

/** Consumo al costo promedio vigente (el costo queda congelado en el movimiento). No permite stock negativo. */
export async function consumirTx(tx: Tx, c: { articuloId: number; depositoId: number; cantidad: string; fecha: Date; laborId?: number; mantenimientoId?: number; observaciones?: string; esDemo?: boolean }, usuarioId: number) {
  if (d(c.cantidad).lte(0)) throw new Error("La cantidad a consumir debe ser mayor a cero");
  const s = await saldo(tx, c.articuloId, c.depositoId);
  if (d(s.cantidad).lessThan(d(c.cantidad))) {
    const art = await tx.articulo.findUnique({ where: { id: c.articuloId } });
    throw new Error(`Stock insuficiente de ${art?.nombre ?? "artículo"}: hay ${d(s.cantidad).toString()} ${art?.unidad ?? ""} en ese depósito`);
  }
  const costo = d(s.costoPromedio);
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: c.articuloId, depositoId: c.depositoId } }, data: { cantidad: { decrement: c.cantidad } } });
  return tx.movimientoStock.create({
    data: {
      fecha: c.fecha, tipo: "CONSUMO", articuloId: c.articuloId, depositoId: c.depositoId, cantidad: d(c.cantidad).neg().toString(), costoUnitario: costo.toString(),
      costoTotal: d(c.cantidad).mul(costo).toDecimalPlaces(2).toString(), laborId: c.laborId ?? null, mantenimientoId: c.mantenimientoId ?? null, observaciones: c.observaciones ?? null, usuarioId, esDemo: c.esDemo ?? false,
    },
  });
}

/** Devuelve al stock un consumo anterior, al MISMO costo con que salió. */
export async function devolverTx(tx: Tx, movimientoId: number, usuarioId: number, motivo: string) {
  const m = await tx.movimientoStock.findUniqueOrThrow({ where: { id: movimientoId } });
  if (m.tipo !== "CONSUMO") throw new Error("Solo se devuelven consumos");
  const cant = d(m.cantidad).abs();
  const s = await saldo(tx, m.articuloId, m.depositoId);
  const nuevoCosto = costoPromedio(s.cantidad.toString(), s.costoPromedio.toString(), cant.toString(), m.costoUnitario.toString());
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: m.articuloId, depositoId: m.depositoId } }, data: { cantidad: { increment: cant.toString() }, costoPromedio: nuevoCosto.toString() } });
  return tx.movimientoStock.create({
    data: { fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), tipo: "DEVOLUCION", articuloId: m.articuloId, depositoId: m.depositoId, cantidad: cant.toString(), costoUnitario: m.costoUnitario, costoTotal: d(m.costoTotal).abs().toString(), laborId: m.laborId, mantenimientoId: m.mantenimientoId, observaciones: motivo, usuarioId },
  });
}

/** Ajuste por conteo físico: el sistema calcula la diferencia contra el saldo actual. */
export async function ajustarStock(a: { articuloId: number; depositoId: number; cantidadContada: string; motivo: string; fecha: Date }, usuarioId: number) {
  if (!a.motivo.trim()) throw new Error("El motivo es obligatorio");
  if (d(a.cantidadContada).isNegative()) throw new Error("La cantidad contada no puede ser negativa");
  return prisma.$transaction(async (tx) => {
    const s = await saldo(tx, a.articuloId, a.depositoId);
    const dif = d(a.cantidadContada).sub(d(s.cantidad));
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: a.articuloId, depositoId: a.depositoId } }, data: { cantidad: a.cantidadContada } });
    const mov = await tx.movimientoStock.create({
      data: { fecha: a.fecha, tipo: "AJUSTE", articuloId: a.articuloId, depositoId: a.depositoId, cantidad: dif.toString(), costoUnitario: s.costoPromedio, costoTotal: dif.mul(d(s.costoPromedio)).toDecimalPlaces(2).toString(), observaciones: a.motivo.trim(), usuarioId },
    });
    await auditar({ usuarioId, operacion: "AJUSTE_STOCK", modulo: "stock", registroId: mov.id, antes: { cantidad: s.cantidad.toString() }, despues: { cantidad: a.cantidadContada, motivo: a.motivo } }, tx);
    return { diferencia: dif.toString() };
  });
}

/**
 * Transferencia entre depósitos: sale del origen al costo promedio vigente y entra al destino con ese
 * mismo costo (recalculando el promedio del destino). Las dos patas comparten `transferenciaId`.
 */
export async function transferirStock(t: { articuloId: number; desdeId: number; haciaId: number; cantidad: string; fecha: Date; observaciones?: string | null; esDemo?: boolean }, usuarioId: number) {
  if (t.desdeId === t.haciaId) throw new Error("El depósito de origen y el de destino tienen que ser distintos");
  if (d(t.cantidad).lte(0)) throw new Error("La cantidad debe ser mayor a cero");
  return prisma.$transaction(async (tx) => {
    const art = await tx.articulo.findFirst({ where: { id: t.articuloId, activo: true } });
    if (!art) throw new Error("Artículo inválido o inactivo");
    if (art.tipo === "CUBIERTA") throw new Error("Las cubiertas se manejan una por una desde Cubiertas");
    if (!(await tx.deposito.findFirst({ where: { id: t.haciaId, activo: true } }))) throw new Error("Depósito de destino inválido");
    const origen = await saldo(tx, t.articuloId, t.desdeId);
    if (d(origen.cantidad).lessThan(d(t.cantidad))) throw new Error(`Stock insuficiente: hay ${d(origen.cantidad).toString()} ${art.unidad.toLowerCase()} en el depósito de origen`);
    const costo = d(origen.costoPromedio);
    const destino = await saldo(tx, t.articuloId, t.haciaId);
    const nuevoCosto = costoPromedio(destino.cantidad.toString(), destino.costoPromedio.toString(), t.cantidad, costo.toString());
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: t.articuloId, depositoId: t.desdeId } }, data: { cantidad: { decrement: t.cantidad } } });
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: t.articuloId, depositoId: t.haciaId } }, data: { cantidad: { increment: t.cantidad }, costoPromedio: nuevoCosto.toString() } });
    const transferenciaId = randomUUID();
    const total = d(t.cantidad).mul(costo).toDecimalPlaces(2);
    const base = { fecha: t.fecha, tipo: "TRANSFERENCIA", articuloId: t.articuloId, costoUnitario: costo.toString(), observaciones: t.observaciones || null, transferenciaId, usuarioId, esDemo: t.esDemo ?? false };
    await tx.movimientoStock.create({ data: { ...base, depositoId: t.desdeId, cantidad: d(t.cantidad).neg().toString(), costoTotal: total.toString() } });
    await tx.movimientoStock.create({ data: { ...base, depositoId: t.haciaId, cantidad: t.cantidad, costoTotal: total.toString() } });
    await auditar({ usuarioId, operacion: "TRANSFERENCIA_STOCK", modulo: "stock", despues: { articulo: art.nombre, cantidad: t.cantidad, desde: t.desdeId, hacia: t.haciaId } }, tx);
    return { transferenciaId };
  });
}

/** Baja (rotura, vencimiento, pérdida): sale al costo promedio vigente; el motivo es obligatorio. */
export async function darDeBajaStock(b: { articuloId: number; depositoId: number; cantidad: string; motivo: string; fecha: Date; esDemo?: boolean }, usuarioId: number) {
  if (!b.motivo.trim()) throw new Error("El motivo es obligatorio");
  if (d(b.cantidad).lte(0)) throw new Error("La cantidad debe ser mayor a cero");
  return prisma.$transaction(async (tx) => {
    const art = await tx.articulo.findFirst({ where: { id: b.articuloId } });
    if (!art) throw new Error("Artículo inválido");
    if (art.tipo === "CUBIERTA") throw new Error("Las cubiertas se dan de baja una por una desde Cubiertas");
    const s = await saldo(tx, b.articuloId, b.depositoId);
    if (d(s.cantidad).lessThan(d(b.cantidad))) throw new Error(`Stock insuficiente: hay ${d(s.cantidad).toString()} ${art.unidad.toLowerCase()} en ese depósito`);
    const costo = d(s.costoPromedio);
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: b.articuloId, depositoId: b.depositoId } }, data: { cantidad: { decrement: b.cantidad } } });
    const mov = await tx.movimientoStock.create({
      data: { fecha: b.fecha, tipo: "BAJA", articuloId: b.articuloId, depositoId: b.depositoId, cantidad: d(b.cantidad).neg().toString(), costoUnitario: costo.toString(), costoTotal: d(b.cantidad).mul(costo).toDecimalPlaces(2).toString(), observaciones: b.motivo.trim(), usuarioId, esDemo: b.esDemo ?? false },
    });
    await auditar({ usuarioId, operacion: "BAJA_STOCK", modulo: "stock", registroId: mov.id, despues: { articulo: art.nombre, cantidad: b.cantidad, motivo: b.motivo } }, tx);
    return mov;
  });
}
