// FB-239: parte diario de hacienda del encargado de campo. Uno por campo y por día (si lo vuelve a mandar ese día,
// se corrige). Lo manda desde el celular con dibujos y botones grandes; el sistema avisa si un día no lo mandó.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { CANTIDADES, CATEGORIAS_HACIENDA, CON_CATEGORIA, campoCategoria, type Cantidad, type Detalle } from "./haciendaCategorias";
export * from "./haciendaCategorias";

/** Día de hoy en Argentina (aaaa-mm-dd), sin hora. */
export const hoyAr = (ahora = new Date()) => ahora.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
export const diaUtc = (s: string) => new Date(`${s}T00:00:00Z`);
export const ayerAr = (ahora = new Date()) => { const d = diaUtc(hoyAr(ahora)); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/**
 * FB-242: solo los campos con parte ganadera: con encargado de campo asignado (FB-245) o con algún lote con ganado
 * vigente a esa fecha (cargado, no anulado, que empezó y todavía no terminó). Los demás no aparecen en el parte, en el
 * informe ni en las alertas.
 */
export const conGanado = (dia: string) => ({
  OR: [
    { encargadoId: { not: null } }, // FB-245: si tiene encargado, es ganadero aunque no tenga el ganado cargado
    { lotes: { some: { usosGanaderos: { some: { activo: true, desde: { lte: diaUtc(dia) }, OR: [{ hasta: null }, { hasta: { gte: diaUtc(dia) } }] } } } } },
  ],
});

/** Campos de los que este usuario manda el parte (los suyos que tienen ganado hoy). */
export const camposDelEncargado = (usuarioId: number, ahora = new Date()) =>
  prisma.campo.findMany({ where: { encargadoId: usuarioId, activo: true, ...conGanado(hoyAr(ahora)) }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } });

export interface EntradaParte { campoId: number; fecha: string; nacidos?: string; observaciones?: string; /** cantidades por categoría: «muertos__VACA» → "2" */ categorias?: Record<string, string> }

/**
 * Guarda (o corrige) el parte de un campo para hoy o ayer. Solo el encargado de ese campo; las cantidades son
 * números enteros de 0 a 9999.
 */
export async function guardarParte(x: EntradaParte, usuarioId: number, ahora = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (![hoyAr(ahora), ayerAr(ahora)].includes(x.fecha)) return { ok: false, error: "Solo se puede mandar el parte de hoy o de ayer" };
  const campo = await prisma.campo.findFirst({ where: { id: x.campoId, encargadoId: usuarioId, activo: true, ...conGanado(x.fecha) } });
  if (!campo) return { ok: false, error: "Ese campo no está a tu cargo" };
  const num = (v: string | undefined) => { const t = (v ?? "").trim() || "0"; return /^\d{1,4}$/.test(t) ? Number(t) : null; };
  const n: Record<Cantidad, number> = { nacidos: 0, muertos: 0, enfermos: 0, faltantes: 0, vacunados: 0 };
  const nac = num(x.nacidos);
  if (nac === null) return { ok: false, error: "Revisá los números" };
  n.nacidos = nac;
  const detalle: Detalle = {};
  for (const k of CON_CATEGORIA) for (const c of CATEGORIAS_HACIENDA) {
    const v = num(x.categorias?.[campoCategoria(k, c)]);
    if (v === null) return { ok: false, error: "Revisá los números" };
    if (v > 0) { (detalle[k] ??= {})[c] = v; n[k] += v; }
  }
  const fecha = diaUtc(x.fecha);
  const observaciones = x.observaciones?.trim() ? x.observaciones.trim().slice(0, 1000) : null;
  const antes = await prisma.parteHacienda.findUnique({ where: { campoId_fecha: { campoId: campo.id, fecha } } });
  const g = await prisma.parteHacienda.upsert({
    where: { campoId_fecha: { campoId: campo.id, fecha } },
    create: { campoId: campo.id, fecha, ...n, detalle, observaciones, usuarioId },
    update: { ...n, detalle, observaciones, usuarioId },
  });
  await auditar({ usuarioId, operacion: antes ? "EDITAR" : "CREAR", modulo: "partes_hacienda", registroId: g.id, antes, despues: g });
  return { ok: true };
}

/** Campos con encargado que no mandaron el parte de ese día (para las alertas). */
export async function camposSinParte(dia: string) {
  const fecha = diaUtc(dia);
  return prisma.campo.findMany({
    where: { activo: true, encargadoId: { not: null }, creadoEn: { lt: new Date(fecha.getTime() + 86400000) }, partesHacienda: { none: { fecha } }, ...conGanado(dia) },
    orderBy: { nombre: "asc" }, select: { id: true, nombre: true, encargado: { select: { nombre: true } } },
  });
}


/** FB-242: campos con ganado en algún momento del período (para el informe por campo). */
export const camposGanaderosEn = (desde: string, hasta: string) =>
  prisma.campo.findMany({
    where: { activo: true, OR: [{ encargadoId: { not: null } }, { lotes: { some: { usosGanaderos: { some: { activo: true, desde: { lte: diaUtc(hasta) }, OR: [{ hasta: null }, { hasta: { gte: diaUtc(desde) } }] } } } } }] },
    orderBy: { nombre: "asc" }, select: { id: true, nombre: true, encargado: { select: { nombre: true } } },
  });
