"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularEvento, guardarEvento, marcarPagado, moverEvento } from "@/lib/calendario";

const v = (f: FormData, k: string) => String(f.get(k) ?? "");

/** FB-295: alta o edición de un evento del calendario. */
export async function guardarEventoAccion(f: FormData) {
  const id = Number(v(f, "id")) || null;
  const u = await requerirPermiso(id ? "calendario.editar" : "calendario.crear");
  const r = await guardarEvento({ fecha: v(f, "fecha"), hora: v(f, "hora"), titulo: v(f, "titulo"), descripcion: v(f, "descripcion"), importe: v(f, "importe"), moneda: v(f, "moneda"), pagado: v(f, "pagado"), repetir: v(f, "repetir"), repetirHasta: v(f, "repetirHasta"), avisoDias: v(f, "avisoDias"), avisoEmails: v(f, "avisoEmails") }, id, u.id);
  const fecha = v(f, "fecha");
  if (!r.ok) redirect(`/calendario?mes=${fecha.slice(0, 7)}&dia=${fecha}${id ? `&evento=${id}` : "&nuevo=1"}&error=${encodeURIComponent(Object.values(r.errores)[0])}#dia`);
  revalidatePath("/calendario");
  redirect(`/calendario?mes=${fecha.slice(0, 7)}&dia=${fecha}&ok=${id ? "editado" : "creado"}#dia`);
}

export async function anularEventoAccion(id: number) {
  const u = await requerirPermiso("calendario.anular");
  const r = await anularEvento(id, u.id);
  if (!r.ok) redirect(`/calendario?error=${encodeURIComponent(r.error)}`);
  revalidatePath("/calendario");
  redirect(`/calendario?mes=${r.fecha.slice(0, 7)}&dia=${r.fecha}&ok=anulado#dia`);
}

/** FB-302: mover un evento a otro día (arrastrar y soltar en la grilla). */
export async function moverEventoAccion(id: number, fecha: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const u = await requerirPermiso("calendario.editar");
    const r = await moverEvento(id, fecha, u.id);
    if (r.ok) revalidatePath("/calendario");
    return r;
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}

/** FB-296: marcar un pago como pagado (o volverlo a pendiente). */
export async function marcarPagadoAccion(id: number, pagado: boolean, fecha?: string) {
  const u = await requerirPermiso("calendario.editar");
  const r = await marcarPagado(id, pagado, u.id, fecha);
  if (!r.ok) redirect(`/calendario?error=${encodeURIComponent(r.error)}`);
  revalidatePath("/calendario");
  redirect(`/calendario?mes=${r.fecha.slice(0, 7)}&dia=${r.fecha}&ok=${pagado ? "pagado" : "pendiente"}#dia`);
}
