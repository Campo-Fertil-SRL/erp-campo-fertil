"use server";
// FB-379: cuenta del canje de cereal por combustible
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularEntregaCanje, registrarEntregaCanje } from "@/lib/flota/canjes";

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const ir = (url: string, r: { ok: boolean; error?: string }, ok: string) => redirect(`${url}${url.includes("?") ? "&" : "?"}${r.ok ? `ok=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);

export async function entregaCanjeAccion(f: FormData) {
  const u = await requerirPermiso("combustible.crear");
  const r = await registrarEntregaCanje({ fecha: g(f, "fecha"), proveedorId: g(f, "proveedorId"), cultivoId: g(f, "cultivoId"), toneladas: g(f, "toneladas"), precioTonelada: g(f, "precioTonelada"), comprobante: g(f, "comprobante"), observaciones: g(f, "observaciones") }, u.id);
  revalidatePath("/flota/canjes");
  ir(`/flota/canjes?proveedor=${g(f, "proveedorId")}`, r, "Entrega de cereal registrada");
}

export async function anularEntregaCanjeAccion(id: number, proveedorId: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await anularEntregaCanje(id, u.id);
  revalidatePath("/flota/canjes");
  ir(`/flota/canjes?proveedor=${proveedorId}`, r, "Entrega anulada");
}
