"use server";
// FB-379: canje de cereal por combustible: canjes, recibos del proveedor y cobro del 10 %
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularMovimientoCanje, registrarCanje, registrarCobroRetencion, registrarReciboCanje } from "@/lib/flota/canjes";

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const ir = (url: string, r: { ok: boolean; error?: string }, ok: string) => redirect(`${url}${url.includes("?") ? "&" : "?"}${r.ok ? `ok=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);
const volver = (f: FormData) => `/flota/canjes?proveedor=${g(f, "proveedorId")}`;
const refrescar = () => { revalidatePath("/flota/canjes"); revalidatePath("/flota/acopios"); };

export async function canjeAccion(f: FormData) {
  const u = await requerirPermiso("combustible.crear");
  const r = await registrarCanje({ fecha: g(f, "fecha"), proveedorId: g(f, "proveedorId"), cultivoId: g(f, "cultivoId"), toneladas: g(f, "toneladas"), precioTonelada: g(f, "precioTonelada"), comprobante: g(f, "comprobante"), observaciones: g(f, "observaciones") }, u.id);
  refrescar();
  ir(volver(f), r, "Canje registrado");
}

export async function reciboAccion(f: FormData) {
  const u = await requerirPermiso("combustible.crear");
  const cargaIds = f.getAll("carga").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  // FB-412: lo que aplica a cada factura («fac__<N°>» = monto)
  const facturas = [...f.entries()].filter(([k, v]) => k.startsWith("fac__") && String(v).trim()).map(([k, v]) => ({ factura: k.slice(5), monto: String(v) }));
  const r = await registrarReciboCanje({ fecha: g(f, "fecha"), proveedorId: g(f, "proveedorId"), monto: g(f, "monto"), cargaIds, facturas, comprobante: g(f, "comprobante"), observaciones: g(f, "observaciones") }, u.id);
  refrescar();
  ir(volver(f), r, "Recibo registrado");
}

export async function cobroRetencionAccion(f: FormData) {
  const u = await requerirPermiso("combustible.crear");
  const r = await registrarCobroRetencion({ fecha: g(f, "fecha"), proveedorId: g(f, "proveedorId"), monto: g(f, "monto"), comprobante: g(f, "comprobante"), observaciones: g(f, "observaciones") }, u.id);
  refrescar();
  ir(volver(f), r, "Cobro del 10 % registrado");
}

export async function anularCanjeAccion(id: number, proveedorId: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await anularMovimientoCanje(id, u.id);
  refrescar();
  ir(`/flota/canjes?proveedor=${proveedorId}`, r, "Anulado");
}
