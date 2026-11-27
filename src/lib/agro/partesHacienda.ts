// FB-239: parte diario de hacienda del encargado de campo. Uno por campo y por día (si lo vuelve a mandar ese día,
// se corrige). Lo manda desde el celular con dibujos y botones grandes; el sistema avisa si un día no lo mandó.
import { prisma } from "../db";
import { Prisma } from "../../generated/prisma/client";
import { auditar } from "../auditoria";
import { CANTIDADES, CATEGORIAS_HACIENDA, CATEGORIAS_NACIDOS, CON_CATEGORIA, campoCategoria, type Cantidad, type Detalle } from "./haciendaCategorias";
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

/**
 * Campos de los que este usuario manda el parte: los asignados a él que tienen ganado hoy. FB-292: con el permiso
 * «partes_hacienda_todos» (encargado general), todos los campos ganaderos; los asignados a él primero.
 */
export async function camposDelEncargado(usuarioId: number, ahora = new Date(), todos = false) {
  const cs = await prisma.campo.findMany({ where: { activo: true, ...(todos ? {} : { encargadoId: usuarioId }), ...conGanado(hoyAr(ahora)) }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, encargadoId: true } });
  return [...cs.filter((c) => c.encargadoId === usuarioId), ...cs.filter((c) => c.encargadoId !== usuarioId)].map(({ id, nombre }) => ({ id, nombre }));
}

export interface EntradaParte { campoId: number; fecha: string; nacidos?: string; observaciones?: string; /** cantidades por categoría: «muertos__VACA» → "2" */ categorias?: Record<string, string>; /** FB-247: si contó, cuántos hay: «conteo__VACA» → "40" */ conteo?: Record<string, string> | null }

/**
 * Guarda (o corrige) el parte de un campo para hoy o ayer. Solo el encargado de ese campo (FB-292: o el encargado
 * general, con «todos»); las cantidades son números enteros de 0 a 9999.
 */
export async function guardarParte(x: EntradaParte, usuarioId: number, ahora = new Date(), todos = false): Promise<{ ok: true } | { ok: false; error: string }> {
  if (![hoyAr(ahora), ayerAr(ahora)].includes(x.fecha)) return { ok: false, error: "Solo se puede mandar el parte de hoy o de ayer" };
  const campo = await prisma.campo.findFirst({ where: { id: x.campoId, activo: true, ...(todos ? {} : { encargadoId: usuarioId }), ...conGanado(x.fecha) } });
  if (!campo) return { ok: false, error: "Ese campo no está a tu cargo" };
  const num = (v: string | undefined) => { const t = (v ?? "").trim() || "0"; return /^\d{1,4}$/.test(t) ? Number(t) : null; };
  const n: Record<Cantidad, number> = { nacidos: 0, muertos: 0, enfermos: 0, faltantes: 0, vacunados: 0, movidos: 0 };
  const detalle: Detalle = {};
  for (const k of CON_CATEGORIA) for (const c of k === "nacidos" ? CATEGORIAS_NACIDOS : CATEGORIAS_HACIENDA) {
    const v = num(x.categorias?.[campoCategoria(k, c)]);
    if (v === null) return { ok: false, error: "Revisá los números" };
    if (v > 0) { (detalle[k] ??= {})[c] = v; n[k] += v; }
  }
  // Nacidos sin ternero/ternera (forma vieja): el total directo
  if (!detalle.nacidos) {
    const nac = num(x.nacidos);
    if (nac === null) return { ok: false, error: "Revisá los números" };
    n.nacidos = nac;
  }
  // FB-247: conteo (opcional): cuántos hay de cada categoría
  let conteo: Record<string, number> | null = null;
  if (x.conteo) {
    conteo = {};
    for (const c of CATEGORIAS_HACIENDA) {
      const v = num(x.conteo[`conteo__${c}`]);
      if (v === null) return { ok: false, error: "Revisá los números" };
      if (v > 0) conteo[c] = v;
    }
  }
  const fecha = diaUtc(x.fecha);
  const observaciones = x.observaciones?.trim() ? x.observaciones.trim().slice(0, 1000) : null;
  const antes = await prisma.parteHacienda.findUnique({ where: { campoId_fecha: { campoId: campo.id, fecha } } });
  const g = await prisma.parteHacienda.upsert({
    where: { campoId_fecha: { campoId: campo.id, fecha } },
    create: { campoId: campo.id, fecha, ...n, detalle, conteo: conteo ?? undefined, observaciones, usuarioId },
    // Si cambia el conteo, la diferencia se vuelve a revisar
    update: { ...n, detalle, conteo: conteo ?? Prisma.DbNull, ...(JSON.stringify(conteo) !== JSON.stringify(antes?.conteo ?? null) ? { conteoRevisado: false } : {}), observaciones, usuarioId },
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

// ───────── FB-246: qué se cambió al corregir un parte ─────────
const NOMBRE_CANT: Record<Cantidad, string> = { nacidos: "Nacieron", muertos: "Murieron", enfermos: "Enfermos", faltantes: "Faltan", vacunados: "Vacunados", movidos: "Movidos entre campos" };
type FotoParte = Partial<Record<Cantidad, number>> & { detalle?: Detalle | null; conteo?: Record<string, number> | null; observaciones?: string | null };

/** Diferencias entre dos versiones de un parte, en palabras: «Murieron · vaca: 1 → 2», «Otra cosa: “—” → “Se cortó el alambre”». */
export function cambiosParte(antes: FotoParte, despues: FotoParte): string[] {
  const r: string[] = [];
  for (const k of CON_CATEGORIA) {
    const a = antes.detalle?.[k] ?? {}, d = despues.detalle?.[k] ?? {};
    const porCat = CATEGORIAS_HACIENDA.filter((c) => (a[c] ?? 0) !== (d[c] ?? 0));
    // Partes viejos sin detalle por categoría: se compara el total
    // (y los nacidos cargados sin ternero/ternera, de antes de FB-248)
    if ((!antes.detalle || (k === "nacidos" && !antes.detalle.nacidos && !despues.detalle?.nacidos)) && (antes[k] ?? 0) !== (despues[k] ?? 0)) { r.push(`${NOMBRE_CANT[k]}: ${antes[k] ?? 0} → ${despues[k] ?? 0}`); continue; }
    for (const c of porCat) r.push(`${NOMBRE_CANT[k]} · ${c.toLowerCase()}: ${a[c] ?? 0} → ${d[c] ?? 0}`);
  }
  // FB-247: el conteo (cuántos hay)
  if (antes.conteo || despues.conteo) {
    if (!antes.conteo) r.push("Agregó el conteo (cuántos hay)");
    else if (!despues.conteo) r.push("Sacó el conteo (cuántos hay)");
    else for (const c of CATEGORIAS_HACIENDA) if ((antes.conteo[c] ?? 0) !== (despues.conteo[c] ?? 0)) r.push(`Hay · ${c.toLowerCase()}: ${antes.conteo[c] ?? 0} → ${despues.conteo[c] ?? 0}`);
  }
  const oa = antes.observaciones?.trim() || "", od = despues.observaciones?.trim() || "";
  if (oa !== od) r.push(`Otra cosa: “${oa || "—"}” → “${od || "—"}”`);
  return r;
}

/** Correcciones de cada parte (las veces que se volvió a mandar), con quién, cuándo y qué cambió. */
export async function historialPartes(ids: number[]) {
  if (!ids.length) return new Map<number, { fecha: Date; usuario: string; cambios: string[] }[]>();
  const regs = await prisma.auditoria.findMany({
    where: { modulo: "partes_hacienda", operacion: "EDITAR", registroId: { in: ids.map(String) } },
    orderBy: { fecha: "asc" }, select: { fecha: true, registroId: true, antes: true, despues: true, usuario: { select: { nombre: true } } },
  });
  const m = new Map<number, { fecha: Date; usuario: string; cambios: string[] }[]>();
  for (const x of regs) {
    const cambios = cambiosParte((x.antes ?? {}) as FotoParte, (x.despues ?? {}) as FotoParte);
    const id = Number(x.registroId);
    m.set(id, [...(m.get(id) ?? []), { fecha: x.fecha, usuario: x.usuario?.nombre ?? "—", cambios: cambios.length ? cambios : ["Lo volvió a mandar sin cambios"] }]);
  }
  return m;
}
