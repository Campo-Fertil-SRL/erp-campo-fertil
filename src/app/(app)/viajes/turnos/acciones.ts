"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { guardarTurno } from "@/lib/viajes/turnos";

/** FB-304: guardar el turno / cupo de un viaje desde el listado de turnos. */
export async function guardarTurnoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  const r = await guardarTurno(id, { fecha: String(f.get("fecha") ?? ""), hora: String(f.get("hora") ?? ""), cupo: String(f.get("cupo") ?? "") }, u.id);
  const volver = String(f.get("volver") ?? "").replace(/^[^?]*/, "");
  revalidatePath("/viajes/turnos");
  const q = new URLSearchParams(volver.slice(1));
  q.delete("ok"); q.delete("error");
  if (r.ok) q.set("ok", String(id)); else q.set("error", r.error);
  redirect(`/viajes/turnos?${q.toString()}#v${id}`);
}
