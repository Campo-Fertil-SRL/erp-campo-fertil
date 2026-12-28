// Stock por artículo y depósito. El saldo solo cambia a través de movimientos (inmutables).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { TIPOS_ENTREGA } from "./tiposEntrega";
import { auditar } from "../auditoria";
import { randomUUID } from "node:crypto";
import { costoPromedio } from "./calculos";

const d = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);

async function saldo(tx: Tx, articuloId: number, depositoId: number) {
  return tx.stockArticulo.upsert({ where: { articuloId_depositoId: { articuloId, depositoId } }, update: {}, create: { articuloId, depositoId } });
}

// ───────── FB-320: lotes ─────────
// Cada artículo puede tener varios lotes por depósito, cada uno con su cantidad y vencimiento. Lote "" = sin lote.
// En las salidas se elige el lote (si hay uno solo con stock, se usa ese). El costo sigue siendo el promedio del depósito.

/** Normaliza el texto del lote ("" = sin lote). */
export const normalizarLote = (l?: string | null) => (l ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
import { SIN_LOTE, nombreLote, type LotesPorArticulo } from "./lotesTipos";
export { SIN_LOTE, nombreLote };
export const loteDeFormulario = (v: string | null | undefined): string | undefined => (!v ? undefined : v === SIN_LOTE ? "" : normalizarLote(v));

/** Si el saldo del depósito no coincide con la suma de sus lotes (datos viejos), la diferencia queda «sin lote». */
async function sincronizarLotes(tx: Tx, articuloId: number, depositoId: number) {
  const s = await tx.stockArticulo.findUnique({ where: { articuloId_depositoId: { articuloId, depositoId } } });
  const suma = (await tx.stockLote.aggregate({ where: { articuloId, depositoId }, _sum: { cantidad: true } }))._sum.cantidad;
  const dif = d(s?.cantidad).sub(d(suma));
  if (dif.isZero()) return;
  const sinLote = await tx.stockLote.upsert({ where: { articuloId_depositoId_lote: { articuloId, depositoId, lote: "" } }, update: {}, create: { articuloId, depositoId, lote: "" } });
  await tx.stockLote.update({ where: { id: sinLote.id }, data: { cantidad: Decimal.max(d(sinLote.cantidad).add(dif), 0).toString() } });
}

/** Suma (o resta) cantidad a un lote. No deja un lote en negativo. */
async function moverLote(tx: Tx, articuloId: number, depositoId: number, lote: string, delta: Decimal.Value, vencimiento?: Date | null) {
  const l = await tx.stockLote.upsert({ where: { articuloId_depositoId_lote: { articuloId, depositoId, lote } }, update: {}, create: { articuloId, depositoId, lote, vencimiento: vencimiento ?? null } });
  const nueva = d(l.cantidad).add(d(delta));
  if (nueva.isNegative()) throw new Error(`Stock insuficiente del ${nombreLote(lote).toLowerCase()}: hay ${d(l.cantidad).toString()}`);
  await tx.stockLote.update({ where: { id: l.id }, data: { cantidad: nueva.toString(), ...(vencimiento ? { vencimiento } : {}) } });
  return l;
}

/** Lotes con stock de un artículo en un depósito (primero los que vencen antes; sin lote al final). */
export async function lotesConStock(tx: Tx, articuloId: number, depositoId: number) {
  await sincronizarLotes(tx, articuloId, depositoId);
  return tx.stockLote.findMany({ where: { articuloId, depositoId, cantidad: { gt: 0 } }, orderBy: [{ vencimiento: { sort: "asc", nulls: "last" } }, { lote: "desc" }] });
}

/**
 * El lote del que sale una cantidad: el elegido (tiene que tener stock suficiente) o, si no se eligió, el único lote con
 * stock. Si hay varios lotes y no se eligió, pide elegirlo.
 */
async function loteDeSalida(tx: Tx, articuloId: number, depositoId: number, lote: string | undefined | null, cantidad: Decimal.Value, articulo: string) {
  const ls = await lotesConStock(tx, articuloId, depositoId);
  if (lote !== undefined && lote !== null) {
    const l = ls.find((x) => x.lote === normalizarLote(lote));
    if (!l) throw new Error(`${articulo}: el ${nombreLote(normalizarLote(lote)).toLowerCase()} no tiene stock en ese depósito`);
    if (d(l.cantidad).lessThan(d(cantidad))) throw new Error(`${articulo}: del ${nombreLote(l.lote).toLowerCase()} hay ${d(l.cantidad).toString()}`);
    return l;
  }
  if (ls.length > 1) throw new Error(`${articulo}: elegí el lote (hay ${ls.length} lotes en ese depósito: ${ls.map((x) => `${nombreLote(x.lote)} ${d(x.cantidad).toString()}`).join(", ")})`);
  if (ls.length === 1 && d(ls[0].cantidad).lessThan(d(cantidad))) throw new Error(`${articulo}: del ${nombreLote(ls[0].lote).toLowerCase()} hay ${d(ls[0].cantidad).toString()}`);
  return ls[0] ?? null;
}

/**
 * Salida automática repartida entre lotes (para procesos sin elección de lote, como la importación del inventario o
 * los repuestos de un mantenimiento): primero lo que está sin lote, después por vencimiento.
 */
async function repartirEntreLotes(tx: Tx, articuloId: number, depositoId: number, cantidad: Decimal.Value) {
  const ls = await lotesConStock(tx, articuloId, depositoId);
  const orden = [...ls.filter((l) => l.lote === ""), ...ls.filter((l) => l.lote !== "")];
  let resta = d(cantidad);
  const partes: { lote: string; cantidad: Decimal }[] = [];
  for (const l of orden) {
    if (resta.lte(0)) break;
    const c = Decimal.min(resta, d(l.cantidad));
    partes.push({ lote: l.lote, cantidad: c });
    resta = resta.sub(c);
  }
  if (resta.gt(0)) partes.push({ lote: "", cantidad: resta }); // no debería pasar: el saldo total ya se controló
  return partes;
}

/** Resta del depósito y de sus lotes (repartido automáticamente) sin crear movimientos: los crea quien llama. */
export async function descontarLotesAutoTx(tx: Tx, articuloId: number, depositoId: number, cantidad: Decimal.Value) {
  const partes = await repartirEntreLotes(tx, articuloId, depositoId, cantidad);
  for (const p of partes) await moverLote(tx, articuloId, depositoId, p.lote, p.cantidad.neg());
  return partes;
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
  await sincronizarLotes(tx, i.articuloId, i.depositoId);
  const lote = normalizarLote(i.loteProveedor);
  await moverLote(tx, i.articuloId, i.depositoId, lote, i.cantidad, i.vencimiento ?? null); // FB-320
  const nuevoCosto = costoPromedio(s.cantidad.toString(), s.costoPromedio.toString(), i.cantidad, i.costoUnitario);
  await tx.stockArticulo.update({
    where: { articuloId_depositoId: { articuloId: i.articuloId, depositoId: i.depositoId } },
    data: { cantidad: { increment: i.cantidad }, costoPromedio: nuevoCosto.toString() },
  });
  const mov = await tx.movimientoStock.create({
    data: {
      fecha: i.fecha, tipo: "INGRESO", articuloId: i.articuloId, depositoId: i.depositoId, cantidad: i.cantidad, costoUnitario: i.costoUnitario,
      costoTotal: d(i.cantidad).mul(d(i.costoUnitario)).toDecimalPlaces(2).toString(), proveedorId: i.proveedorId ?? null, loteProveedor: lote || null,
      vencimiento: i.vencimiento ?? null, comprobante: i.comprobante ?? null, observaciones: i.observaciones ?? null, recepcionId: i.recepcionId ?? null, usuarioId, esDemo: i.esDemo ?? false,
    },
  });
  await auditar({ usuarioId, operacion: "INGRESO_STOCK", modulo: "stock", registroId: mov.id, despues: { articulo: art.nombre, cantidad: i.cantidad, costoUnitario: i.costoUnitario, lote: lote || null } }, tx);
  return mov;
}

export const ingresarStock = (i: Ingreso, usuarioId: number) => prisma.$transaction((tx) => ingresarStockTx(tx, i, usuarioId));

/**
 * Consumo al costo promedio vigente (el costo queda congelado en el movimiento). No permite stock negativo.
 * FB-320: sale del lote elegido (`lote`; "" = sin lote). Con `auto`, se reparte entre lotes (un movimiento por lote).
 * Devuelve el costo total (y los movimientos).
 */
export async function consumirTx(tx: Tx, c: { articuloId: number; depositoId: number; cantidad: string; fecha: Date; laborId?: number; mantenimientoId?: number; observaciones?: string; esDemo?: boolean; lote?: string | null; auto?: boolean }, usuarioId: number) {
  if (d(c.cantidad).lte(0)) throw new Error("La cantidad a consumir debe ser mayor a cero");
  const s = await saldo(tx, c.articuloId, c.depositoId);
  const art = await tx.articulo.findUnique({ where: { id: c.articuloId } });
  if (d(s.cantidad).lessThan(d(c.cantidad))) throw new Error(`Stock insuficiente de ${art?.nombre ?? "artículo"}: hay ${d(s.cantidad).toString()} ${art?.unidad ?? ""} en ese depósito`);
  const costo = d(s.costoPromedio);
  let partes: { lote: string; cantidad: Decimal }[];
  if (c.auto && (c.lote === undefined || c.lote === null)) partes = await repartirEntreLotes(tx, c.articuloId, c.depositoId, c.cantidad);
  else { const l = await loteDeSalida(tx, c.articuloId, c.depositoId, c.lote, c.cantidad, art?.nombre ?? "Artículo"); partes = [{ lote: l?.lote ?? "", cantidad: d(c.cantidad) }]; }
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: c.articuloId, depositoId: c.depositoId } }, data: { cantidad: { decrement: c.cantidad } } });
  const movimientos = [];
  let costoTotal = new Decimal(0);
  for (const p of partes) {
    await moverLote(tx, c.articuloId, c.depositoId, p.lote, p.cantidad.neg());
    const total = p.cantidad.mul(costo).toDecimalPlaces(2);
    costoTotal = costoTotal.add(total);
    movimientos.push(await tx.movimientoStock.create({
      data: {
        fecha: c.fecha, tipo: "CONSUMO", articuloId: c.articuloId, depositoId: c.depositoId, cantidad: p.cantidad.neg().toString(), costoUnitario: costo.toString(),
        costoTotal: total.toString(), laborId: c.laborId ?? null, mantenimientoId: c.mantenimientoId ?? null, loteProveedor: p.lote || null, observaciones: c.observaciones ?? null, usuarioId, esDemo: c.esDemo ?? false,
      },
    }));
  }
  return { costoTotal, movimientos };
}

/** Devuelve al stock un consumo anterior, al MISMO costo con que salió. */
export async function devolverTx(tx: Tx, movimientoId: number, usuarioId: number, motivo: string) {
  const m = await tx.movimientoStock.findUniqueOrThrow({ where: { id: movimientoId } });
  if (m.tipo !== "CONSUMO") throw new Error("Solo se devuelven consumos");
  const cant = d(m.cantidad).abs();
  const s = await saldo(tx, m.articuloId, m.depositoId);
  const nuevoCosto = costoPromedio(s.cantidad.toString(), s.costoPromedio.toString(), cant.toString(), m.costoUnitario.toString());
  await sincronizarLotes(tx, m.articuloId, m.depositoId);
  await moverLote(tx, m.articuloId, m.depositoId, m.loteProveedor ?? "", cant); // FB-320: vuelve a su lote
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: m.articuloId, depositoId: m.depositoId } }, data: { cantidad: { increment: cant.toString() }, costoPromedio: nuevoCosto.toString() } });
  return tx.movimientoStock.create({
    data: { fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), tipo: "DEVOLUCION", articuloId: m.articuloId, depositoId: m.depositoId, cantidad: cant.toString(), costoUnitario: m.costoUnitario, costoTotal: d(m.costoTotal).abs().toString(), laborId: m.laborId, mantenimientoId: m.mantenimientoId, loteProveedor: m.loteProveedor, vencimiento: m.vencimiento, observaciones: motivo, usuarioId },
  });
}

/**
 * Ajuste por conteo físico: el sistema calcula la diferencia contra el saldo actual.
 * FB-320: el conteo es de un lote (el elegido; si el artículo tiene un solo lote en el depósito, ese). Se puede contar un
 * lote nuevo (que no estaba cargado), con su vencimiento.
 */
/** FB-356: con `txExterna` corre dentro de esa transacción (varios productos a la vez: todo o nada). */
const enTx = <T,>(txExterna: Tx | undefined, fn: (tx: Tx) => Promise<T>) => (txExterna ? fn(txExterna) : prisma.$transaction(fn));

export async function ajustarStock(a: { articuloId: number; depositoId: number; cantidadContada: string; motivo: string; fecha: Date; lote?: string | null; vencimiento?: Date | null }, usuarioId: number, txExterna?: Tx) {
  if (!a.motivo.trim()) throw new Error("El motivo es obligatorio");
  if (d(a.cantidadContada).isNegative()) throw new Error("La cantidad contada no puede ser negativa");
  return enTx(txExterna, async (tx) => {
    const s = await saldo(tx, a.articuloId, a.depositoId);
    const ls = await lotesConStock(tx, a.articuloId, a.depositoId);
    let lote: string;
    if (a.lote !== undefined && a.lote !== null) lote = normalizarLote(a.lote);
    else if (ls.length <= 1) lote = ls[0]?.lote ?? "";
    else { const art = await tx.articulo.findUnique({ where: { id: a.articuloId } }); throw new Error(`${art?.nombre ?? "Artículo"}: elegí qué lote contaste (hay ${ls.length} lotes en ese depósito)`); }
    const actualLote = d((await tx.stockLote.findUnique({ where: { articuloId_depositoId_lote: { articuloId: a.articuloId, depositoId: a.depositoId, lote } } }))?.cantidad);
    const dif = d(a.cantidadContada).sub(actualLote);
    await moverLote(tx, a.articuloId, a.depositoId, lote, dif, a.vencimiento ?? null);
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: a.articuloId, depositoId: a.depositoId } }, data: { cantidad: d(s.cantidad).add(dif).toString() } });
    const mov = await tx.movimientoStock.create({
      data: { fecha: a.fecha, tipo: "AJUSTE", articuloId: a.articuloId, depositoId: a.depositoId, cantidad: dif.toString(), costoUnitario: s.costoPromedio, costoTotal: dif.mul(d(s.costoPromedio)).toDecimalPlaces(2).toString(), loteProveedor: lote || null, vencimiento: a.vencimiento ?? null, observaciones: a.motivo.trim(), usuarioId },
    });
    await auditar({ usuarioId, operacion: "AJUSTE_STOCK", modulo: "stock", registroId: mov.id, antes: { cantidad: actualLote.toString(), lote: lote || null }, despues: { cantidad: a.cantidadContada, motivo: a.motivo, lote: lote || null } }, tx);
    return { diferencia: dif.toString() };
  });
}

/**
 * FB-471: toma el próximo N° de remito interno del talonario del depósito (ej. «2-10679»), dentro de la transacción del
 * movimiento: si el movimiento no se registra, el número no se gasta. Sin talonario cargado en el depósito, null.
 */
export async function tomarRemitoInterno(tx: Tx, depositoId: number): Promise<string | null> {
  const r = await tx.$queryRawUnsafe<{ pto: number; n: number }[]>(
    `UPDATE "depositos" SET "remito_proximo" = "remito_proximo" + 1 WHERE "id" = $1 AND "remito_pto_venta" IS NOT NULL AND "remito_proximo" IS NOT NULL RETURNING "remito_pto_venta" AS pto, "remito_proximo" - 1 AS n`, depositoId);
  return r[0] ? `${r[0].pto}-${r[0].n}` : null;
}

/** FB-471: un remito interno por depósito de donde sale, en un mismo registro de varios productos. */
export function remitosPorDeposito() {
  const m = new Map<number, string | null>();
  return {
    tomar: async (tx: Tx, depositoId: number) => { if (!m.has(depositoId)) m.set(depositoId, await tomarRemitoInterno(tx, depositoId)); return m.get(depositoId) ?? null; },
    numeros: () => [...m.values()].filter((x): x is string => !!x),
  };
}

/**
 * Transferencia entre depósitos: sale del origen al costo promedio vigente y entra al destino con ese
 * mismo costo (recalculando el promedio del destino). Las dos patas comparten `transferenciaId`.
 */
export async function transferirStock(t: { articuloId: number; desdeId: number; haciaId: number; cantidad: string; fecha: Date; observaciones?: string | null; esDemo?: boolean; lote?: string | null; remitoInterno?: string | null }, usuarioId: number, txExterna?: Tx) {
  if (t.desdeId === t.haciaId) throw new Error("El depósito de origen y el de destino tienen que ser distintos");
  if (d(t.cantidad).lte(0)) throw new Error("La cantidad debe ser mayor a cero");
  return enTx(txExterna, async (tx) => {
    const art = await tx.articulo.findFirst({ where: { id: t.articuloId, activo: true } });
    if (!art) throw new Error("Artículo inválido o inactivo");
    if (art.tipo === "CUBIERTA") throw new Error("Las cubiertas se manejan una por una desde Cubiertas");
    if (!(await tx.deposito.findFirst({ where: { id: t.haciaId, activo: true } }))) throw new Error("Depósito de destino inválido");
    const origen = await saldo(tx, t.articuloId, t.desdeId);
    if (d(origen.cantidad).lessThan(d(t.cantidad))) throw new Error(`Stock insuficiente: hay ${d(origen.cantidad).toString()} ${art.unidad.toLowerCase()} en el depósito de origen`);
    const costo = d(origen.costoPromedio);
    // FB-320: el lote pasa al otro depósito con su vencimiento
    const lote = await loteDeSalida(tx, t.articuloId, t.desdeId, t.lote, t.cantidad, art.nombre);
    const nombre = lote?.lote ?? "";
    await moverLote(tx, t.articuloId, t.desdeId, nombre, d(t.cantidad).neg());
    await sincronizarLotes(tx, t.articuloId, t.haciaId);
    await moverLote(tx, t.articuloId, t.haciaId, nombre, t.cantidad, lote?.vencimiento ?? null);
    const destino = await saldo(tx, t.articuloId, t.haciaId);
    const nuevoCosto = costoPromedio(destino.cantidad.toString(), destino.costoPromedio.toString(), t.cantidad, costo.toString());
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: t.articuloId, depositoId: t.desdeId } }, data: { cantidad: { decrement: t.cantidad } } });
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: t.articuloId, depositoId: t.haciaId } }, data: { cantidad: { increment: t.cantidad }, costoPromedio: nuevoCosto.toString() } });
    const transferenciaId = randomUUID();
    const total = d(t.cantidad).mul(costo).toDecimalPlaces(2);
    const base = { fecha: t.fecha, tipo: "TRANSFERENCIA", articuloId: t.articuloId, costoUnitario: costo.toString(), observaciones: t.observaciones || null, remitoInterno: t.remitoInterno ?? null, transferenciaId, loteProveedor: nombre || null, vencimiento: lote?.vencimiento ?? null, usuarioId, esDemo: t.esDemo ?? false };
    await tx.movimientoStock.create({ data: { ...base, depositoId: t.desdeId, cantidad: d(t.cantidad).neg().toString(), costoTotal: total.toString() } });
    await tx.movimientoStock.create({ data: { ...base, depositoId: t.haciaId, cantidad: t.cantidad, costoTotal: total.toString() } });
    await auditar({ usuarioId, operacion: "TRANSFERENCIA_STOCK", modulo: "stock", despues: { articulo: art.nombre, cantidad: t.cantidad, desde: t.desdeId, hacia: t.haciaId } }, tx);
    return { transferenciaId };
  });
}

/** Baja (rotura, vencimiento, pérdida): sale al costo promedio vigente; el motivo es obligatorio. */
export async function darDeBajaStock(b: { articuloId: number; depositoId: number; cantidad: string; motivo: string; fecha: Date; esDemo?: boolean; lote?: string | null; tipo?: "BAJA" | "ENTREGA" | "INTERNO"; comprobante?: string | null; tipoEntrega?: string | null; remitoInterno?: string | null }, usuarioId: number, txExterna?: Tx) {
  if (!b.motivo.trim()) throw new Error("El motivo es obligatorio");
  if (d(b.cantidad).lte(0)) throw new Error("La cantidad debe ser mayor a cero");
  return enTx(txExterna, async (tx) => {
    const art = await tx.articulo.findFirst({ where: { id: b.articuloId } });
    if (!art) throw new Error("Artículo inválido");
    if (art.tipo === "CUBIERTA") throw new Error("Las cubiertas se dan de baja una por una desde Cubiertas");
    const s = await saldo(tx, b.articuloId, b.depositoId);
    if (d(s.cantidad).lessThan(d(b.cantidad))) throw new Error(`Stock insuficiente: hay ${d(s.cantidad).toString()} ${art.unidad.toLowerCase()} en ese depósito`);
    const costo = d(s.costoPromedio);
    const lote = await loteDeSalida(tx, b.articuloId, b.depositoId, b.lote, b.cantidad, art.nombre); // FB-320
    await moverLote(tx, b.articuloId, b.depositoId, lote?.lote ?? "", d(b.cantidad).neg());
    await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: b.articuloId, depositoId: b.depositoId } }, data: { cantidad: { decrement: b.cantidad } } });
    const mov = await tx.movimientoStock.create({
      data: { fecha: b.fecha, tipo: b.tipo ?? "BAJA", tipoEntrega: b.tipo === "ENTREGA" ? b.tipoEntrega ?? null : null, comprobante: b.comprobante?.trim().slice(0, 60) || null, remitoInterno: b.remitoInterno ?? null, articuloId: b.articuloId, depositoId: b.depositoId, cantidad: d(b.cantidad).neg().toString(), costoUnitario: costo.toString(), costoTotal: d(b.cantidad).mul(costo).toDecimalPlaces(2).toString(), loteProveedor: lote?.lote || null, vencimiento: lote?.vencimiento ?? null, observaciones: b.motivo.trim(), usuarioId, esDemo: b.esDemo ?? false },
    });
    await auditar({ usuarioId, operacion: b.tipo === "ENTREGA" ? "ENTREGA_STOCK" : b.tipo === "INTERNO" ? "MOVIMIENTO_INTERNO" : "BAJA_STOCK", modulo: "stock", registroId: mov.id, despues: { articulo: art.nombre, cantidad: b.cantidad, motivo: b.motivo, comprobante: b.comprobante ?? null, tipoEntrega: b.tipoEntrega ?? null, remitoInterno: b.remitoInterno ?? null } }, tx);
    return mov;
  });
}

/** FB-320: lotes con stock de todos los artículos (para los selectores de lote de los formularios). */
export async function lotesPorArticulo(where: { articuloId?: { in: number[] } } = {}): Promise<LotesPorArticulo> {
  const ls = await prisma.stockLote.findMany({ where: { ...where, cantidad: { gt: 0 } }, orderBy: [{ vencimiento: { sort: "asc", nulls: "last" } }, { lote: "desc" }] });
  const r: LotesPorArticulo = {};
  for (const l of ls) (r[`${l.articuloId}-${l.depositoId}`] ??= []).push({ lote: l.lote, vencimiento: l.vencimiento ? l.vencimiento.toISOString().slice(0, 10) : null, cantidad: l.cantidad.toString() });
  return r;
}

/**
 * FB-325: deja un lote en la cantidad pedida (importación del inventario con lotes): si sube, entra la diferencia al
 * costo indicado (o al promedio); si baja, sale como ajuste de ese lote. Devuelve cuántos movimientos generó (0 o 1).
 */
export async function fijarLoteTx(tx: Tx, x: { articuloId: number; depositoId: number; lote: string; cantidad: Decimal.Value; costoUnitario?: Decimal.Value | null; vencimiento?: Date | null; fecha: Date; observaciones: string }, usuarioId: number): Promise<number> {
  const lote = normalizarLote(x.lote);
  await sincronizarLotes(tx, x.articuloId, x.depositoId);
  const l = await tx.stockLote.findUnique({ where: { articuloId_depositoId_lote: { articuloId: x.articuloId, depositoId: x.depositoId, lote } } });
  if (l && x.vencimiento && l.vencimiento?.getTime() !== x.vencimiento.getTime()) await tx.stockLote.update({ where: { id: l.id }, data: { vencimiento: x.vencimiento } });
  const dif = d(x.cantidad).sub(d(l?.cantidad));
  if (dif.isZero()) return 0;
  const s = await saldo(tx, x.articuloId, x.depositoId);
  if (dif.gt(0)) {
    await ingresarStockTx(tx, { articuloId: x.articuloId, depositoId: x.depositoId, cantidad: dif.toString(), costoUnitario: d(x.costoUnitario ?? s.costoPromedio).toString(), fecha: x.fecha, loteProveedor: lote || null, vencimiento: x.vencimiento ?? null, observaciones: x.observaciones }, usuarioId);
    return 1;
  }
  const costo = d(s.costoPromedio);
  await moverLote(tx, x.articuloId, x.depositoId, lote, dif);
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId: x.articuloId, depositoId: x.depositoId } }, data: { cantidad: { decrement: dif.neg().toString() } } });
  const mov = await tx.movimientoStock.create({ data: { fecha: x.fecha, tipo: "AJUSTE", articuloId: x.articuloId, depositoId: x.depositoId, cantidad: dif.toString(), costoUnitario: costo.toString(), costoTotal: dif.mul(costo).toDecimalPlaces(2).toString(), loteProveedor: lote || null, vencimiento: l?.vencimiento ?? null, observaciones: x.observaciones, usuarioId } });
  await auditar({ usuarioId, operacion: "AJUSTE_STOCK", modulo: "stock", registroId: mov.id, antes: { cantidad: d(l?.cantidad).toString(), lote: lote || null }, despues: { cantidad: d(x.cantidad).toString(), motivo: x.observaciones } }, tx);
  return 1;
}

/**
 * FB-334: salida de mercadería entregada a un tercero (venta de insumos, préstamo, entrega a un productor…): sale del
 * lote elegido al costo promedio, con a quién se entregó y el remito.
 */
export async function entregarATercero(e: { articuloId: number; depositoId: number; cantidad: string; destinatario: string; comprobante?: string | null; observaciones?: string | null; fecha: Date; lote?: string | null; tipoEntrega?: string | null; remitoInterno?: string | null }, usuarioId: number, txExterna?: Tx) {
  const a = e.destinatario.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!a) throw new Error("Indicá a quién se entregó");
  // FB-357: venta, canje o pesificación
  if (e.tipoEntrega && !TIPOS_ENTREGA[e.tipoEntrega]) throw new Error("Tipo de entrega inválido");
  return darDeBajaStock({ articuloId: e.articuloId, depositoId: e.depositoId, cantidad: e.cantidad, fecha: e.fecha, lote: e.lote, tipo: "ENTREGA", tipoEntrega: e.tipoEntrega || null, comprobante: e.comprobante, remitoInterno: e.remitoInterno ?? null, motivo: [`${e.tipoEntrega ? `${TIPOS_ENTREGA[e.tipoEntrega]}: e` : "E"}ntrega a ${a}`, e.observaciones?.trim()].filter(Boolean).join(" · ") }, usuarioId, txExterna);
}

/**
 * FB-356: varios movimientos de stock a la vez (ajustes, transferencias, bajas o entregas de varios productos):
 * todos en una sola transacción; si uno falla (por ejemplo, stock insuficiente), no se registra ninguno y el error
 * dice en qué renglón.
 */
export async function movimientosEnLote<T, R = unknown>(renglones: T[], hacer: (r: T, tx: Tx) => Promise<R>, despues?: (tx: Tx, hechos: R[]) => Promise<unknown>): Promise<{ ok: true; cantidad: number } | { ok: false; error: string }> {
  if (!renglones.length) return { ok: false, error: "Cargá al menos un producto" };
  try {
    await prisma.$transaction(async (tx) => {
      const hechos: R[] = [];
      for (const [i, r] of renglones.entries()) {
        try { hechos.push(await hacer(r, tx)); } catch (e) { throw new Error(`Renglón ${i + 1}: ${(e as Error).message}`); }
      }
      if (despues) await despues(tx, hechos); // FB-496: lo que va después de todos los renglones, en la misma transacción
    }, { timeout: 120000 });
    return { ok: true, cantidad: renglones.length };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
