"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { guardarMermasCereal } from "@/lib/planta/mermas";

export type EstadoMermas = { ok?: boolean; mensaje?: string; errores?: Record<string, string> } | undefined;

/** FB-208: guarda la humedad base, la tabla de humedad y los % de volátil, manipuleo y zaranda de un cereal. */
export async function guardarMermasAccion(productoId: number, _p: EstadoMermas, f: FormData): Promise<EstadoMermas> {
  try {
    const u = await requerirPermiso("planta.editar");
    const g = (k: string) => String(f.get(k) ?? "");
    const r = await guardarMermasCereal(productoId, { humedadBase: g("humedadBase"), volatil: g("volatil"), manipuleo: g("manipuleo"), zaranda: g("zaranda"), tabla: g("tabla") }, u.id);
    if (!r.ok) return { ok: false, errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados" };
    revalidatePath("/planta/mermas");
    return { ok: true, mensaje: `Guardado (${r.filas} fila(s) en la tabla de humedad)` };
  } catch (e) { return { ok: false, mensaje: (e as Error).message }; }
}
