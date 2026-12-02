"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularOrdenCarga, crearOrdenCarga, numeroOrden, type EntradaOrden } from "@/lib/viajes/ordenCarga";

export type EstadoOrden = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;
const CAMPOS: (keyof EntradaOrden)[] = ["fecha", "campoId", "contratista", "productoId", "tipoTransporte", "unidadId", "choferId", "transportistaId", "choferTexto", "patente", "acoplado", "choferCuil", "tipoEquipo", "destinoId", "hora", "turno", "observaciones"];

/** FB-309: guarda la orden de carga y crea el viaje. */
export async function crearOrdenAccion(_p: EstadoOrden, f: FormData): Promise<EstadoOrden> {
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, String(f.get(c) ?? "")])) as Record<string, string>;
  const u = await requerirPermiso("viajes.crear");
  const r = await crearOrdenCarga(valores, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
  revalidatePath("/viajes/turnos");
  revalidatePath("/viajes");
  redirect(`/viajes/turnos?dia=${valores.fecha}&ok=${encodeURIComponent(`Orden de carga ${numeroOrden(r.numero)} guardada: se creó el viaje ${r.viaje} (a completar)`)}`);
}

export async function anularOrdenAccion(id: number, dia: string) {
  const u = await requerirPermiso("viajes.anular");
  const r = await anularOrdenCarga(id, u.id);
  revalidatePath("/viajes/turnos");
  redirect(`/viajes/turnos?dia=${dia}&${r.ok ? `ok=${encodeURIComponent("Orden de carga anulada (y su viaje)")}` : `error=${encodeURIComponent(r.error)}`}`);
}
