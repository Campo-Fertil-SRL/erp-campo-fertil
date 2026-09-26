// Utilidades compartidas por ventas/cobranzas y compras/pagos.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { parsearNumero } from "../validaciones";

export type Errores = Record<string, string>;
export type Resultado<T = { id: number }> = ({ ok: true } & T) | { ok: false; errores: Errores };

export const fechaDe = (s: string | undefined | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
export const numero = (s: string | undefined | null) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? p : null; };
export const hoyUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
export const d = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : typeof v === "object" && !(v instanceof Decimal) ? v.toString() : (v as Decimal.Value));

export interface MedioEntrada { medio: string; importe: string; cuentaId: string; referencia?: string; fechaDiferida?: string }
export interface ImputacionEntrada { comprobanteId: string; importe: string }

/** Normaliza los medios que llegan del formulario (descarta filas vacías). */
export function leerMedios(medios: MedioEntrada[]) {
  return medios
    .filter((m) => m.importe?.trim() || m.cuentaId)
    .map((m) => ({ medio: m.medio, importe: numero(m.importe), cuentaId: m.cuentaId ? Number(m.cuentaId) : null, referencia: m.referencia?.trim() || null, fechaDiferida: fechaDe(m.fechaDiferida) }));
}

/** Normaliza imputaciones (descarta vacías/cero). */
export function leerImputaciones(imps: ImputacionEntrada[]) {
  return imps.map((i) => ({ comprobanteId: Number(i.comprobanteId), importe: numero(i.importe) })).filter((i) => i.comprobanteId && i.importe && i.importe !== "0");
}

export async function cuentasActivas(ids: number[], tx: Tx | typeof prisma = prisma) {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return true;
  return (await tx.cuentaTesoreria.count({ where: { id: { in: unicos }, activo: true } })) === unicos.length;
}

/** Siguiente número para (tipo, letra, punto de venta) de los comprobantes de venta; se llama con el bloqueo tomado. */
export async function siguienteNumeroVenta(tx: Tx, tipo: string, letra: string, puntoVenta: number) {
  const ult = await tx.comprobanteCliente.aggregate({ where: { tipo, letra, puntoVenta }, _max: { numero: true } });
  return (ult._max.numero ?? 0) + 1;
}

/** Bloqueo de la transacción para numeraciones e imputaciones concurrentes (una clave por circuito). */
export const bloquear = (tx: Tx, clave: number) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${clave})`;
export class ErrorFinanzas extends Error {
  constructor(public errores: Errores) { super("Operación inválida"); }
}

export const LOCK_VENTAS = 7101, LOCK_COMPRAS_FIN = 7102, LOCK_TESORERIA = 7103;
