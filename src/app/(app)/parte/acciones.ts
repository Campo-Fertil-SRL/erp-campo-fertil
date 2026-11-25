"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso, tienePermiso } from "@/lib/auth";
import { guardarParte } from "@/lib/agro/partesHacienda";
import { guardarMovimiento, trasladoHabilitado } from "@/lib/agro/stockHacienda";

export type EstadoParte = { ok?: boolean; error?: string } | undefined;

/** FB-239: el encargado manda (o corrige) el parte de hacienda de su campo. */
export async function mandarParteAccion(_p: EstadoParte, f: FormData): Promise<EstadoParte> {
  try {
    const u = await requerirPermiso("partes_hacienda.crear");
    const v = (k: string) => String(f.get(k) ?? "");
    const campos = Object.fromEntries([...f.entries()].filter(([k]) => k.includes("__")).map(([k, x]) => [k, String(x)]));
    const categorias = Object.fromEntries(Object.entries(campos).filter(([k]) => !k.startsWith("conteo__")));
    const conteo = v("conto") === "1" ? Object.fromEntries(Object.entries(campos).filter(([k]) => k.startsWith("conteo__"))) : null; // FB-247
    const r = await guardarParte({ campoId: Number(v("campoId")), fecha: v("fecha"), nacidos: v("nacidos"), observaciones: v("observaciones"), categorias, conteo }, u.id, new Date(), tienePermiso(u, "partes_hacienda_todos.crear"));
    if (!r.ok) return { error: r.error };
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/parte");
  revalidatePath("/ganaderia/partes");
  return { ok: true };
}

/** FB-247: el encargado avisa un traslado de animales a otro campo (se habilita con el parámetro HACIENDA_TRASLADO_ENCARGADO). */
export async function avisarTrasladoAccion(_p: EstadoParte, f: FormData): Promise<EstadoParte> {
  try {
    const u = await requerirPermiso("partes_hacienda.crear");
    if (!(await trasladoHabilitado())) return { error: "Todavía no está habilitado" };
    const x = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]));
    const r = await guardarMovimiento({ ...x, tipo: "TRASLADO" }, u.id, "ENCARGADO", tienePermiso(u, "partes_hacienda_todos.crear"));
    if (!r.ok) return { error: r.error };
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/ganaderia/stock");
  return { ok: true };
}
