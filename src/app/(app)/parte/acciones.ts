"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { guardarParte } from "@/lib/agro/partesHacienda";

export type EstadoParte = { ok?: boolean; error?: string } | undefined;

/** FB-239: el encargado manda (o corrige) el parte de hacienda de su campo. */
export async function mandarParteAccion(_p: EstadoParte, f: FormData): Promise<EstadoParte> {
  try {
    const u = await requerirPermiso("partes_hacienda.crear");
    const v = (k: string) => String(f.get(k) ?? "");
    const categorias = Object.fromEntries([...f.entries()].filter(([k]) => k.includes("__")).map(([k, x]) => [k, String(x)]));
    const r = await guardarParte({ campoId: Number(v("campoId")), fecha: v("fecha"), nacidos: v("nacidos"), observaciones: v("observaciones"), categorias }, u.id);
    if (!r.ok) return { error: r.error };
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/parte");
  revalidatePath("/ganaderia/partes");
  return { ok: true };
}
