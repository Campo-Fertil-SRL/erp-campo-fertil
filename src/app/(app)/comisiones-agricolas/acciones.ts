"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { calcularComisionAgricola, cambiarEstadoComision } from "@/lib/agro/comisiones";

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
