"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { crearGastosRepartidos, type EntradaGastoRepartido } from "@/lib/flota/gastosRepartidos";

export type EstadoGasto = { errores?: Record<string, string>; mensaje?: string } | undefined;

/** Alta de un gasto de flota, repartido o no entre vehículos y meses (FB-143). */
export async function crearGastoAccion(entrada: EntradaGastoRepartido): Promise<EstadoGasto> {
  let ids: number[];
  try {
    const u = await requerirPermiso("gastos_flota.crear");
    const r = await crearGastosRepartidos(entrada, u.id);
    if (!r.ok) return { errores: r.errores, mensaje: "Revisá los campos marcados" };
    ids = r.ids;
  } catch (e) { return { mensaje: (e as Error).message }; }
  revalidatePath("/gastos-flota");
  redirect(ids.length === 1 ? `/gastos-flota/${ids[0]}?ok=creado` : `/gastos-flota?ok=${encodeURIComponent(`Se cargaron ${ids.length} gastos`)}`);
}
