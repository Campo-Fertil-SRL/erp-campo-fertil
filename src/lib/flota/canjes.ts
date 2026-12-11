// FB-379: canje de cereal por combustible. El ingreso al acopio «por canje» se carga en toneladas × precio por tonelada
// (el precio por litro sale de monto ÷ litros) y suma a la cuenta del canje del proveedor; el cereal que se le entrega
// resta. El saldo se lleva en monto (y en toneladas, por cultivo).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const num = (v?: string) => { const p = parsearNumero(v ?? ""); return p === null || p === "NaN" ? null : new Decimal(p); };
const fechaDe = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : null);

export interface DatosCanje { cultivoId?: string; toneladas?: string; precioTonelada?: string }

/** Valida el canje del ingreso y devuelve el monto (toneladas × precio por tonelada). */
export function montoCanje(x: DatosCanje): R<{ cultivoId: number; toneladas: Decimal; precio: Decimal; monto: Decimal }> {
  const cultivoId = Number(x.cultivoId);
  if (!Number.isInteger(cultivoId) || cultivoId <= 0) return { ok: false, error: "Elegí el cereal del canje" };
  const t = num(x.toneladas), p = num(x.precioTonelada);
  if (!t || t.lte(0) || t.decimalPlaces() > 3) return { ok: false, error: "Toneladas del canje inválidas" };
  if (!p || p.lte(0) || p.decimalPlaces() > 2) return { ok: false, error: "Precio por tonelada inválido" };
  return { ok: true, cultivoId, toneladas: t, precio: p, monto: t.mul(p).toDecimalPlaces(2) };
}

/** El combustible recibido por canje (desde el ingreso al acopio, en su misma transacción). */
export async function registrarRecibidoTx(tx: Tx, x: { fecha: Date; proveedorId: number; cultivoId: number; toneladas: Decimal; precio: Decimal; monto: Decimal; movimientoAcopioId: number; comprobante?: string | null; observaciones?: string | null }, usuarioId: number) {
  if (!(await tx.cultivo.findUnique({ where: { id: x.cultivoId } }))) throw new Error("Cereal inválido");
  return tx.canjeCereal.create({ data: { fecha: x.fecha, tipo: "RECIBIDO", proveedorId: x.proveedorId, cultivoId: x.cultivoId, toneladas: x.toneladas.toString(), precioTonelada: x.precio.toString(), monto: x.monto.toString(), movimientoAcopioId: x.movimientoAcopioId, comprobante: x.comprobante ?? null, observaciones: x.observaciones ?? null, usuarioId } });
}

/** Cereal entregado al proveedor (resta de la cuenta del canje). */
export async function registrarEntregaCanje(x: { fecha?: string; proveedorId?: string; cultivoId?: string; toneladas?: string; precioTonelada?: string; comprobante?: string; observaciones?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(x.fecha);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  const proveedorId = Number(x.proveedorId);
  if (!Number.isInteger(proveedorId) || !(await prisma.proveedor.findUnique({ where: { id: proveedorId } }))) return { ok: false, error: "Elegí el proveedor" };
  const m = montoCanje(x);
  if (!m.ok) return m;
  if (!(await prisma.cultivo.findUnique({ where: { id: m.cultivoId } }))) return { ok: false, error: "Cereal inválido" };
  const c = await prisma.$transaction(async (tx) => {
    const c = await tx.canjeCereal.create({ data: { fecha, tipo: "ENTREGA", proveedorId, cultivoId: m.cultivoId, toneladas: m.toneladas.toString(), precioTonelada: m.precio.toString(), monto: m.monto.toString(), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `canje-${c.id}`, despues: c }, tx);
    return c;
  });
  return { ok: true, id: c.id };
}

/** Anular una entrega de cereal (el combustible recibido se anula desde el acopio, anulando el ingreso). */
export async function anularEntregaCanje(id: number, usuarioId: number): Promise<R> {
  const c = await prisma.canjeCereal.findUnique({ where: { id } });
  if (!c || c.anulado) return { ok: false, error: "No existe o ya está anulado" };
  if (c.tipo !== "ENTREGA") return { ok: false, error: "El combustible recibido se anula desde el acopio (anulando el ingreso)" };
  await prisma.$transaction(async (tx) => {
    await tx.canjeCereal.update({ where: { id }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "combustible", registroId: `canje-${id}`, antes: c }, tx);
  });
  return { ok: true };
}

/** Saldo por proveedor: recibido (combustible) − entregado (cereal), en monto y toneladas por cereal. Positivo = les debemos. */
export async function saldosCanje() {
  const movs = await prisma.canjeCereal.findMany({ where: { anulado: false }, include: { proveedor: { select: { razonSocial: true } }, cultivo: { select: { nombre: true } } } });
  const por = new Map<number, { proveedorId: number; proveedor: string; recibido: Decimal; entregado: Decimal; toneladas: Map<string, Decimal>; ultima: Date }>();
  for (const m of movs) {
    const x = por.get(m.proveedorId) ?? { proveedorId: m.proveedorId, proveedor: m.proveedor.razonSocial, recibido: new Decimal(0), entregado: new Decimal(0), toneladas: new Map(), ultima: m.fecha };
    const signo = m.tipo === "RECIBIDO" ? 1 : -1;
    if (signo > 0) x.recibido = x.recibido.add(m.monto.toString()); else x.entregado = x.entregado.add(m.monto.toString());
    x.toneladas.set(m.cultivo.nombre, (x.toneladas.get(m.cultivo.nombre) ?? new Decimal(0)).add(new Decimal(m.toneladas.toString()).mul(signo)));
    if (m.fecha > x.ultima) x.ultima = m.fecha;
    por.set(m.proveedorId, x);
  }
  return [...por.values()].map((x) => ({ ...x, saldo: x.recibido.sub(x.entregado) })).sort((a, b) => a.proveedor.localeCompare(b.proveedor));
}
