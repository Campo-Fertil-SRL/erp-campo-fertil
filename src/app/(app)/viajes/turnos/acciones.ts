"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { guardarTurnosOrigen, numerarOrigen } from "@/lib/viajes/turnos";

const volverA = (f: FormData, dia: string, origenId: number, r: { ok: true } | { ok: false; error: string }, msj: string) => {
  const q = new URLSearchParams(String(f.get("volver") ?? "").replace(/^\?/, ""));
  q.delete("ok"); q.delete("error");
  if (r.ok) q.set("ok", msj); else q.set("error", r.error);
  revalidatePath("/viajes/turnos");
  redirect(`/viajes/turnos?${q.toString()}#o${dia}-${origenId}`);
};

/** FB-305: guardar los turnos (N°, hora, cupo) de los viajes de un origen en el día. */
export async function guardarTurnosAccion(dia: string, origenId: number, f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  const ids = f.getAll("id").map((x) => Number(x));
  const filas = ids.map((id) => ({ id, numero: String(f.get(`numero_${id}`) ?? ""), hora: String(f.get(`hora_${id}`) ?? ""), cupo: String(f.get(`cupo_${id}`) ?? "") }));
  volverA(f, dia, origenId, await guardarTurnosOrigen(dia, origenId, filas, u.id), "guardado");
}

/** FB-305: numerar 1, 2, 3… los viajes de un origen en el día. */
export async function numerarAccion(dia: string, origenId: number, f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  volverA(f, dia, origenId, await numerarOrigen(dia, origenId, u.id), "numerado");
}
