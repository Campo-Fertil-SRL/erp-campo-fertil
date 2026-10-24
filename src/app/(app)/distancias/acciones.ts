"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { guardarDistancia } from "@/lib/viajes/distancias";
import type { EstadoRapido } from "@/components/FormRapido";

/** Distancia de un recorrido a mano (FB-100): reemplaza la guardada. */
export async function guardarDistanciaAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("lugares.editar");
    const km = Number(String(f.get("km") ?? "").replace(/\./g, ""));
    await guardarDistancia(Number(f.get("origenId")), Number(f.get("destinoId")), km, u.id);
    revalidatePath("/distancias");
    return { ok: true, mensaje: "Distancia guardada: se va a proponer en los viajes de ese recorrido." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
