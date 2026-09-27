"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { calcularComisionAgricola, cambiarEstadoComision, calcularComisionesAgronomos } from "@/lib/agro/comisiones";

export async function calcularComisionAccion(siembraId: number, f: FormData) {
  const u = await requerirPermiso("comisiones_agricolas.crear");
  let ok = "comision";
  try {
    await calcularComisionAgricola(siembraId, Number(f.get("reglaId")), u.id);
  } catch (e) {
    ok = `error:${encodeURIComponent((e as Error).message)}`;
  }
  revalidatePath(`/siembras/${siembraId}`);
  redirect(`/siembras/${siembraId}?ok=${ok}#comisiones`);
}

export async function estadoComisionAccion(id: number, estado: "APROBADA" | "ANULADA", volver: string) {
  const u = await requerirPermiso(estado === "APROBADA" ? "comisiones_agricolas.aprobar" : "comisiones_agricolas.anular");
  await cambiarEstadoComision(id, estado, u.id);
  revalidatePath(volver);
  redirect(volver);
}

/** Calcula de una vez las comisiones de los ingenieros agrónomos de todas las siembras cosechadas (FB-017). */
export async function calcularAgronomosAccion() {
  const u = await requerirPermiso("comisiones_agricolas.crear");
  const r = await calcularComisionesAgronomos(u.id);
  const partes = [`${r.calculadas.length} comisión(es) calculada(s)`];
  if (r.yaCalculadas) partes.push(`${r.yaCalculadas} ya estaban calculadas`);
  if (r.sinRegla.length) partes.push(`${r.sinRegla.length} siembra(s) sin regla para su agrónomo: ${r.sinRegla.slice(0, 5).join("; ")}${r.sinRegla.length > 5 ? "…" : ""}`);
  if (r.errores.length) partes.push(`${r.errores.length} con error: ${r.errores.slice(0, 3).join("; ")}`);
  revalidatePath("/comisiones-agricolas");
  redirect(`/comisiones-agricolas?msg=${encodeURIComponent(partes.join(" · "))}`);
}
