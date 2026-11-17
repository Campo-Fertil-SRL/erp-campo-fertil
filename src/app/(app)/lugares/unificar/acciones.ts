"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { unificarLugares } from "@/lib/lugares/unificar";

/** Unifica orígenes / destinos repetidos en uno (FB-207). */
export async function unificarLugaresAccion(destinoId: number, origenIds: number[]) {
  try {
    const u = await requerirPermiso("lugares.editar");
    const r = await unificarLugares(destinoId, origenIds, u.id);
    if (!r.ok) return { ok: false as const, mensaje: r.error };
    revalidatePath("/lugares");
    return { ok: true as const, mensaje: `Listo: ${r.nombres.join(", ")} → «${r.destino}». Se pasaron ${r.r.viajes} dato(s) de viajes (origen, destino o retorno), ${r.r.tarifas} tarifa(s) y ${r.r.distancias} distancia(s).` };
  } catch (e) { return { ok: false as const, mensaje: (e as Error).message }; }
}
