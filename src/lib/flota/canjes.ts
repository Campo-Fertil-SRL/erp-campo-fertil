// FB-379: canje de cereal con un proveedor de combustible.
// CANJE: toneladas × precio = subtotal; + IVA 10,5 % = total con IVA; − comisión del corredor (1 % del subtotal + IVA 21 %)
// − 10 % del subtotal (sin IVA), que se cobra al final = neto: el crédito del canje. Las cargas de combustible «a cuenta del
// canje» (ingresos al acopio, con el precio de la factura) las cubre el proveedor con RECIBOS, que descuentan del crédito.
// COBRO_RETENCION: el cobro del 10 %.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const num = (v?: string) => { const p = parsearNumero(v ?? ""); return p === null || p === "NaN" ? null : new Decimal(p); };
const fechaDe = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : null);
const r2 = (d: Decimal) => d.toDecimalPlaces(2);

export const TASAS_CANJE = { iva: new Decimal("0.105"), comision: new Decimal("0.01"), ivaComision: new Decimal("0.21"), retencion: new Decimal("0.10") };
export const TIPOS_CANJE: Record<string, string> = { CANJE: "Canje (cereal entregado)", RECIBO: "Recibo del proveedor", COBRO_RETENCION: "Cobro del 10 %" };

/** Cuentas del canje a partir de las toneladas y el precio por tonelada. */
export function calcularCanje(toneladas: Decimal.Value, precioTonelada: Decimal.Value) {
  const subtotal = r2(new Decimal(toneladas).mul(precioTonelada));
  const iva = r2(subtotal.mul(TASAS_CANJE.iva));
  const comision = r2(subtotal.mul(TASAS_CANJE.comision));
  const comisionIva = r2(comision.mul(TASAS_CANJE.ivaComision));
  const retencion = r2(subtotal.mul(TASAS_CANJE.retencion));
  const total = subtotal.add(iva);
  return { subtotal, iva, total, comision, comisionIva, retencion, neto: total.sub(comision).sub(comisionIva).sub(retencion) };
}

const proveedorValido = async (v?: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 && (await prisma.proveedor.findUnique({ where: { id: n } })) ? n : null; };

export async function registrarCanje(x: { fecha?: string; proveedorId?: string; cultivoId?: string; toneladas?: string; precioTonelada?: string; comprobante?: string; observaciones?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(x.fecha);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  const proveedorId = await proveedorValido(x.proveedorId);
  if (!proveedorId) return { ok: false, error: "Elegí el proveedor" };
  const cultivoId = Number(x.cultivoId);
  if (!Number.isInteger(cultivoId) || !(await prisma.cultivo.findUnique({ where: { id: cultivoId } }))) return { ok: false, error: "Elegí el cereal" };
  const t = num(x.toneladas), p = num(x.precioTonelada);
  if (!t || t.lte(0) || t.decimalPlaces() > 3) return { ok: false, error: "Toneladas inválidas" };
  if (!p || p.lte(0) || p.decimalPlaces() > 2) return { ok: false, error: "Precio por tonelada inválido" };
  const c = calcularCanje(t, p);
  const reg = await prisma.$transaction(async (tx) => {
    const reg = await tx.canjeCereal.create({ data: { fecha, tipo: "CANJE", proveedorId, cultivoId, toneladas: t.toString(), precioTonelada: p.toString(), subtotal: c.subtotal.toString(), iva: c.iva.toString(), comision: c.comision.toString(), comisionIva: c.comisionIva.toString(), retencion: c.retencion.toString(), monto: c.neto.toString(), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `canje-${reg.id}`, despues: reg }, tx);
    return reg;
  });
  return { ok: true, id: reg.id };
}

/** Recibo del proveedor: cubre cargas a cuenta del canje (facturas) y descuenta del crédito. Sin monto: la suma de las cargas. */
export async function registrarReciboCanje(x: { fecha?: string; proveedorId?: string; monto?: string; cargaIds?: number[]; facturas?: { factura: string; monto: string }[]; comprobante?: string; observaciones?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(x.fecha);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  const proveedorId = await proveedorValido(x.proveedorId);
  if (!proveedorId) return { ok: false, error: "Elegí el proveedor" };
  const ids = [...new Set(x.cargaIds ?? [])];
  const cargas = ids.length ? await prisma.movimientoAcopio.findMany({ where: { id: { in: ids } } }) : [];
  for (const c of cargas) {
    if (c.anulado || c.tipo === "AJUSTE" || !c.porCanje || c.proveedorId !== proveedorId) return { ok: false, error: "Hay cargas que no son del canje de este proveedor" };
    if (c.canjeReciboId) return { ok: false, error: "Hay cargas que ya tienen recibo" };
  }
  if (cargas.length !== ids.length) return { ok: false, error: "Hay cargas que no existen" };
  // FB-412: lo que aplica a cada factura (como mucho, lo que le falta pagar)
  const pendientes = new Map((await facturasCanje(proveedorId)).map((f) => [f.factura, f]));
  const facs: { factura: string; monto: Decimal; completa: boolean }[] = [];
  for (const q of x.facturas ?? []) {
    const f = pendientes.get(q.factura.trim().toUpperCase());
    const m = num(q.monto);
    if (!m || m.lte(0)) continue;
    if (!f) return { ok: false, error: `La factura ${q.factura} no tiene saldo a pagar` };
    if (m.decimalPlaces() > 2 || m.gt(f.saldo.add(0.01))) return { ok: false, error: `A la factura ${f.factura} le faltan ${f.saldo.toFixed(2)}: no se le puede aplicar ${m.toFixed(2)}` };
    facs.push({ factura: f.factura, monto: m, completa: f.saldo.sub(m).lte(0.01) });
  }
  const suma = cargas.reduce((t, c) => t.add(new Decimal(c.importe.toString()).abs()), new Decimal(0)).add(facs.reduce((t, f) => t.add(f.monto), new Decimal(0)));
  const monto = x.monto?.trim() ? num(x.monto) : suma;
  if (!monto || monto.lte(0) || monto.decimalPlaces() > 2) return { ok: false, error: "Monto del recibo inválido (o elegí las cargas que cubre)" };
  const reg = await prisma.$transaction(async (tx) => {
    const reg = await tx.canjeCereal.create({ data: { fecha, tipo: "RECIBO", proveedorId, monto: monto.toString(), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    if (ids.length) await tx.movimientoAcopio.updateMany({ where: { id: { in: ids } }, data: { canjeReciboId: reg.id } });
    if (facs.length) await tx.aplicacionReciboCanje.createMany({ data: facs.map((f) => ({ reciboId: reg.id, proveedorId, factura: f.factura, monto: f.monto.toString() })) });
    // Una factura que queda pagada del todo: sus cargas quedan cubiertas por este recibo
    for (const f of facs.filter((z) => z.completa)) await tx.movimientoAcopio.updateMany({ where: { proveedorId, porCanje: true, anulado: false, factura: f.factura, canjeReciboId: null }, data: { canjeReciboId: reg.id } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `canje-${reg.id}`, despues: { ...reg, cargas: ids, facturas: facs.map((f) => ({ factura: f.factura, monto: f.monto.toString() })) } }, tx);
    return reg;
  });
  return { ok: true, id: reg.id };
}

/** Cobro del 10 % que se retuvo en los canjes. */
export async function registrarCobroRetencion(x: { fecha?: string; proveedorId?: string; monto?: string; comprobante?: string; observaciones?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(x.fecha);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  const proveedorId = await proveedorValido(x.proveedorId);
  if (!proveedorId) return { ok: false, error: "Elegí el proveedor" };
  const monto = num(x.monto);
  if (!monto || monto.lte(0) || monto.decimalPlaces() > 2) return { ok: false, error: "Monto inválido" };
  const reg = await prisma.$transaction(async (tx) => {
    const reg = await tx.canjeCereal.create({ data: { fecha, tipo: "COBRO_RETENCION", proveedorId, monto: monto.toString(), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `canje-${reg.id}`, despues: reg }, tx);
    return reg;
  });
  return { ok: true, id: reg.id };
}

/** Anular un canje, recibo o cobro (el recibo libera las cargas que cubría). */
export async function anularMovimientoCanje(id: number, usuarioId: number): Promise<R> {
  const c = await prisma.canjeCereal.findUnique({ where: { id } });
  if (!c || c.anulado) return { ok: false, error: "No existe o ya está anulado" };
  await prisma.$transaction(async (tx) => {
    await tx.canjeCereal.update({ where: { id }, data: { anulado: true } });
    if (c.tipo === "RECIBO") await tx.movimientoAcopio.updateMany({ where: { canjeReciboId: id }, data: { canjeReciboId: null } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "combustible", registroId: `canje-${id}`, antes: c }, tx);
  });
  return { ok: true };
}

/**
 * Situación por proveedor: crédito de los canjes (neto) − lo aplicado en recibos = crédito disponible; cargas a cuenta del
 * canje y las que todavía no tienen recibo; el 10 % retenido y lo que falta cobrar.
 */
export async function saldosCanje() {
  const [movs, cargas] = await Promise.all([
    prisma.canjeCereal.findMany({ where: { anulado: false }, include: { proveedor: { select: { razonSocial: true } }, cultivo: { select: { nombre: true } } } }),
    prisma.movimientoAcopio.findMany({ where: { porCanje: true, anulado: false, tipo: { in: ["INGRESO", "SALIDA", "INSUMO"] }, proveedorId: { not: null } }, select: { proveedorId: true, importe: true, canjeReciboId: true, litros: true, factura: true, fecha: true, id: true, precioLitro: true, tipo: true } }),
  ]);
  const cero = () => new Decimal(0);
  type S = { proveedorId: number; proveedor: string; credito: Decimal; aplicado: Decimal; cargas: Decimal; sinRecibo: Decimal; litros: Decimal; retencion: Decimal; cobrado: Decimal; toneladas: Map<string, Decimal>; facturado: Decimal; litrosFacturados: Decimal; sinFacturar: Decimal; litrosSinFacturar: Decimal; ultimaCarga?: { fecha: Date; id: number; precio: Decimal } };
  const por = new Map<number, S>();
  const de = (id: number, nombre: string) => { let x = por.get(id); if (!x) { x = { proveedorId: id, proveedor: nombre, credito: cero(), aplicado: cero(), cargas: cero(), sinRecibo: cero(), litros: cero(), retencion: cero(), cobrado: cero(), toneladas: new Map(), facturado: cero(), litrosFacturados: cero(), sinFacturar: cero(), litrosSinFacturar: cero() }; por.set(id, x); } return x; };
  for (const m of movs) {
    const x = de(m.proveedorId, m.proveedor.razonSocial), monto = new Decimal(m.monto.toString());
    if (m.tipo === "CANJE") {
      x.credito = x.credito.add(monto); x.retencion = x.retencion.add(m.retencion?.toString() ?? 0);
      const c = m.cultivo?.nombre ?? "—"; x.toneladas.set(c, (x.toneladas.get(c) ?? cero()).add(m.toneladas?.toString() ?? 0));
    } else if (m.tipo === "RECIBO") x.aplicado = x.aplicado.add(monto);
    else x.cobrado = x.cobrado.add(monto);
  }
  if (cargas.length) {
    const nombres = new Map((await prisma.proveedor.findMany({ where: { id: { in: [...new Set(cargas.map((c) => c.proveedorId!))] } }, select: { id: true, razonSocial: true } })).map((p) => [p.id, p.razonSocial]));
    for (const c of cargas) {
      const x = de(c.proveedorId!, nombres.get(c.proveedorId!) ?? ""), imp = new Decimal(c.importe.toString()).abs();
      const l = new Decimal(c.litros.toString()).abs();
      x.cargas = x.cargas.add(imp); x.litros = x.litros.add(l);
      // FB-422: facturado (cargas con N° de factura) y pendiente de facturar
      if (c.factura) { x.facturado = x.facturado.add(imp); x.litrosFacturados = x.litrosFacturados.add(l); } else { x.sinFacturar = x.sinFacturar.add(imp); x.litrosSinFacturar = x.litrosSinFacturar.add(l); }
      if (!c.canjeReciboId) x.sinRecibo = x.sinRecibo.add(imp);
      // FB-436: el último precio por litro del combustible cargado (para pasar el 10 % a litros, aproximado)
      const pl = new Decimal(c.precioLitro.toString());
      if (c.tipo !== "INSUMO" && l.gt(0) && pl.gt(0) && (!x.ultimaCarga || c.fecha > x.ultimaCarga.fecha || (+c.fecha === +x.ultimaCarga.fecha && c.id > x.ultimaCarga.id))) x.ultimaCarga = { fecha: c.fecha, id: c.id, precio: pl };
    }
    // FB-412: lo pagado en parte de las facturas que todavía no se completaron ya no está «sin recibo»
    const sinCubrir = await prisma.movimientoAcopio.findMany({ where: { porCanje: true, anulado: false, canjeReciboId: null, factura: { not: null } }, select: { proveedorId: true, factura: true }, distinct: ["proveedorId", "factura"] });
    const abiertas = new Set(sinCubrir.map((c) => `${c.proveedorId}|${c.factura}`));
    for (const a of await prisma.aplicacionReciboCanje.findMany({ where: { recibo: { anulado: false } }, select: { proveedorId: true, factura: true, monto: true } }))
      if (abiertas.has(`${a.proveedorId}|${a.factura}`)) { const x = por.get(a.proveedorId); if (x) x.sinRecibo = Decimal.max(0, x.sinRecibo.sub(a.monto.toString())); }
  }
  // FB-422: saldo en pesos = crédito de los canjes − lo cargado (facturado + pendiente de facturar)
  // FB-436: el 10 % a cobrar en litros (aproximado, al último precio por litro cargado; null si no hay cargas con precio)
  return [...por.values()].map((x) => {
    const retencionPendiente = x.retencion.sub(x.cobrado);
    return { ...x, disponible: x.credito.sub(x.aplicado), retencionPendiente, saldo: x.credito.sub(x.cargas), precioLitroUltimo: x.ultimaCarga?.precio ?? null, litrosRetencion: x.ultimaCarga ? retencionPendiente.div(x.ultimaCarga.precio).toDecimalPlaces(0) : null };
  }).sort((a, b) => a.proveedor.localeCompare(b.proveedor));
}

/** FB-393: crédito del canje que le queda a un proveedor para cargas nuevas: lo acreditado − lo aplicado en recibos − las cargas todavía sin recibo. */
export async function creditoCanjeRestante(proveedorId: number) {
  const s = (await saldosCanje()).find((x) => x.proveedorId === proveedorId);
  return { proveedor: s?.proveedor ?? "", restante: s ? Decimal.max(0, s.disponible.sub(s.sinRecibo)) : new Decimal(0) };
}

/**
 * FB-412: facturas del proveedor (cargas a cuenta del canje con N° de factura): total, lo aplicado en recibos (los montos
 * por factura y, de los recibos anteriores que tildaban cargas, el importe de esas cargas) y el saldo que falta pagar.
 */
export async function facturasCanje(proveedorId: number) {
  const [cargas, aps] = await Promise.all([
    prisma.movimientoAcopio.findMany({ where: { proveedorId, porCanje: true, anulado: false, tipo: { in: ["INGRESO", "SALIDA", "INSUMO"] }, factura: { not: null } }, select: { factura: true, importe: true, litros: true, fecha: true, canjeReciboId: true } }),
    prisma.aplicacionReciboCanje.findMany({ where: { proveedorId, recibo: { anulado: false } }, select: { factura: true, monto: true, reciboId: true } }),
  ]);
  const por = new Map<string, { factura: string; total: Decimal; aplicado: Decimal; litros: Decimal; cargas: number; desde: Date; hasta: Date }>();
  for (const c of cargas) {
    const f = c.factura!, imp = new Decimal(c.importe.toString()).abs();
    const x = por.get(f) ?? { factura: f, total: new Decimal(0), aplicado: new Decimal(0), litros: new Decimal(0), cargas: 0, desde: c.fecha, hasta: c.fecha };
    x.total = x.total.add(imp); x.litros = x.litros.add(new Decimal(c.litros.toString()).abs()); x.cargas++;
    if (c.fecha < x.desde) x.desde = c.fecha;
    if (c.fecha > x.hasta) x.hasta = c.fecha;
    // Cubierta por un recibo que no aplicó montos a esta factura (recibos de antes, por cargas tildadas)
    if (c.canjeReciboId && !aps.some((a) => a.reciboId === c.canjeReciboId && a.factura === f)) x.aplicado = x.aplicado.add(imp);
    por.set(f, x);
  }
  for (const a of aps) { const x = por.get(a.factura); if (x) x.aplicado = x.aplicado.add(a.monto.toString()); }
  return [...por.values()].map((x) => ({ ...x, saldo: Decimal.max(x.total.sub(x.aplicado), 0) })).sort((a, b) => a.desde.getTime() - b.desde.getTime() || a.factura.localeCompare(b.factura));
}
