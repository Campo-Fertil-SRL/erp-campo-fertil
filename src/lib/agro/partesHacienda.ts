// FB-239: parte diario de hacienda del encargado de campo. Uno por campo y por día (si lo vuelve a mandar ese día,
// se corrige). Lo manda desde el celular con dibujos y botones grandes; el sistema avisa si un día no lo mandó.
import { prisma } from "../db";
import { auditar } from "../auditoria";

/** Día de hoy en Argentina (aaaa-mm-dd), sin hora. */
export const hoyAr = (ahora = new Date()) => ahora.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
export const diaUtc = (s: string) => new Date(`${s}T00:00:00Z`);
export const ayerAr = (ahora = new Date()) => { const d = diaUtc(hoyAr(ahora)); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

export const CANTIDADES = ["nacidos", "muertos", "enfermos", "faltantes"] as const;
export type Cantidad = (typeof CANTIDADES)[number];

/** Campos de los que este usuario manda el parte. */
export const camposDelEncargado = (usuarioId: number) =>
  prisma.campo.findMany({ where: { encargadoId: usuarioId, activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } });

export interface EntradaParte { campoId: number; fecha: string; nacidos?: string; muertos?: string; enfermos?: string; faltantes?: string; observaciones?: string }

/**
 * Guarda (o corrige) el parte de un campo para hoy o ayer. Solo el encargado de ese campo; las cantidades son
 * números enteros de 0 a 9999.
 */
export async function guardarParte(x: EntradaParte, usuarioId: number, ahora = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (![hoyAr(ahora), ayerAr(ahora)].includes(x.fecha)) return { ok: false, error: "Solo se puede mandar el parte de hoy o de ayer" };
  const campo = await prisma.campo.findFirst({ where: { id: x.campoId, encargadoId: usuarioId, activo: true } });
  if (!campo) return { ok: false, error: "Ese campo no está a tu cargo" };
  const n: Record<Cantidad, number> = { nacidos: 0, muertos: 0, enfermos: 0, faltantes: 0 };
  for (const k of CANTIDADES) {
    const t = (x[k] ?? "").trim() || "0";
    if (!/^\d{1,4}$/.test(t)) return { ok: false, error: "Revisá los números" };
    n[k] = Number(t);
  }
  const fecha = diaUtc(x.fecha);
  const observaciones = x.observaciones?.trim() ? x.observaciones.trim().slice(0, 1000) : null;
  const antes = await prisma.parteHacienda.findUnique({ where: { campoId_fecha: { campoId: campo.id, fecha } } });
  const g = await prisma.parteHacienda.upsert({
    where: { campoId_fecha: { campoId: campo.id, fecha } },
    create: { campoId: campo.id, fecha, ...n, observaciones, usuarioId },
    update: { ...n, observaciones, usuarioId },
  });
  await auditar({ usuarioId, operacion: antes ? "EDITAR" : "CREAR", modulo: "partes_hacienda", registroId: g.id, antes, despues: g });
  return { ok: true };
}

/** Campos con encargado que no mandaron el parte de ese día (para las alertas). */
export async function camposSinParte(dia: string) {
  const fecha = diaUtc(dia);
  return prisma.campo.findMany({
    where: { activo: true, encargadoId: { not: null }, creadoEn: { lt: new Date(fecha.getTime() + 86400000) }, partesHacienda: { none: { fecha } } },
    orderBy: { nombre: "asc" }, select: { id: true, nombre: true, encargado: { select: { nombre: true } } },
  });
}
