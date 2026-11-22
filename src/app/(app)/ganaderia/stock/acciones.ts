"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularMovimiento, guardarMovimiento, marcarConteoRevisado } from "@/lib/agro/stockHacienda";

export type EstadoMov = { ok?: boolean; error?: string; mensaje?: string } | undefined;

/** FB-247: la oficina carga stock inicial, compras, ventas y traslados entre campos. */
export async function guardarMovimientoAccion(_p: EstadoMov, f: FormData): Promise<EstadoMov> {
  try {
    const u = await requerirPermiso("ganaderia.editar");
    const r = await guardarMovimiento(Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])), u.id);
    if (!r.ok) return { error: r.error };
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/ganaderia/stock");
  return { ok: true, mensaje: "Movimiento guardado." };
}

export async function anularMovimientoAccion(id: number, campoId: number, f: FormData) {
  const u = await requerirPermiso("ganaderia.editar");
  const r = await anularMovimiento(id, String(f.get("motivo") ?? ""), u.id);
  revalidatePath("/ganaderia/stock");
  redirect(`/ganaderia/stock?campo=${campoId}${r.ok ? "" : `&error=${encodeURIComponent(r.error)}`}`);
}

export async function marcarRevisadoAccion(parteId: number) {
  const u = await requerirPermiso("ganaderia.editar");
  const campoId = await marcarConteoRevisado(parteId, u.id);
  revalidatePath("/ganaderia/stock");
  redirect(`/ganaderia/stock?campo=${campoId}`);
}
