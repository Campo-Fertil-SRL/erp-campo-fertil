"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { parsearNumero } from "@/lib/validaciones";
import { guardarKmMensual } from "@/lib/flota/kmMensual";
import type { EstadoRapido } from "@/components/FormRapido";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Km de un camión en un mes, a mano (FB-088). Km vacío = quitar el dato de ese mes. */
export async function guardarKmAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("km_equipos.editar");
    const equipoId = Number(t(f, "equipoId"));
    if (!equipoId) return { mensaje: "Elegí el camión", errores: { equipoId: "Obligatorio" } };
    if (!/^\d{4}-\d{2}$/.test(t(f, "mes"))) return { mensaje: "Elegí el mes", errores: { mes: "Obligatorio" } };
    const km = t(f, "km") ? parsearNumero(t(f, "km")) : null;
    const r = await guardarKmMensual({ equipoId, mes: t(f, "mes"), km, observaciones: t(f, "observaciones") }, u.id);
    revalidatePath("/km-equipos");
    revalidatePath("/resultado-camiones");
    const mes = t(f, "mes").split("-").reverse().join("/");
    return { ok: true, mensaje: r.quitado ? `Se quitaron los km de ${r.camion} en ${mes}.` : `Km de ${r.camion} en ${mes} guardados.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
