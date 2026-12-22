"use server";
import { redirect } from "next/navigation";
import { Decimal } from "decimal.js";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { agregarFijacion, aplicarEgreso, desaplicarEgreso, anularContratoCereal, anularLiquidacion, guardarLiquidacion, cancelarSaldo, guardarContratoCereal, reabrirSaldo, quitarFijacion, revalorizarCosechas, type EntradaContratoCereal } from "@/lib/planta/contratos";

export type EstadoContrato = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;
const valoresDe = (f: FormData) => Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])) as Record<string, string>;

/** FB-232: alta o edición de un contrato de venta de cereal. */
export async function guardarContratoAccion(id: number | null, _p: EstadoContrato, f: FormData): Promise<EstadoContrato> {
  const valores = valoresDe(f);
  let nuevoId: number;
  try {
    const u = await requerirPermiso(id ? "planta.editar" : "planta.crear");
    const r = await guardarContratoCereal(valores as EntradaContratoCereal, id, u.id);
    if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
    nuevoId = r.id;
  } catch (e) { return { mensaje: (e as Error).message, valores }; }
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${nuevoId}?ok=${id ? "editado" : "creado"}`);
}

export async function agregarFijacionAccion(contratoId: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await agregarFijacion(contratoId, valoresDe(f), u.id);
  if (!r.ok) redirect(`/planta/contratos/${contratoId}?error=${encodeURIComponent(Object.values(r.errores).join(" · "))}`);
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${contratoId}?ok=fijado`);
}

export async function quitarFijacionAccion(id: number) {
  const u = await requerirPermiso("planta.editar");
  const contratoId = await quitarFijacion(id, u.id);
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta/contratos");
  redirect(contratoId ? `/planta/contratos/${contratoId}?ok=quitada` : "/planta/contratos");
}

export async function anularContratoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("planta.anular");
  const r = await anularContratoCereal(id, String(f.get("motivo") ?? ""), u.id);
  if (!r.ok) redirect(`/planta/contratos/${id}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${id}?ok=anulado`);
}

/** FB-232: vuelve a valorizar todas las cosechas con los contratos y las cotizaciones. */
export async function revalorizarAccion() {
  await requerirPermiso("planta.editar");
  const r = await revalorizarCosechas();
  revalidatePath("/cosechas");
  redirect(`/planta/contratos?ok=${encodeURIComponent(r ? `Cosechas valorizadas: ${r.cambiadas} cambiaron${r.sinCotizacion ? ` · ${r.sinCotizacion} sin cotización de su cereal` : ""}` : "No se pudo valorizar")}`);
}

/** FB-259: cancelar el saldo que queda de un contrato, o deshacerlo. */
export async function cancelarSaldoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await cancelarSaldo(id, String(f.get("motivo") ?? ""), u.id);
  if (!r.ok) redirect(`/planta/contratos/${id}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas();
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${id}?ok=cancelado`);
}

export async function reabrirSaldoAccion(id: number) {
  const u = await requerirPermiso("planta.editar");
  const r = await reabrirSaldo(id, u.id);
  if (!r.ok) redirect(`/planta/contratos/${id}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas();
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${id}?ok=reabierto`);
}

/** FB-261: liquidación del comprador con sus gastos. */
export async function guardarLiquidacionAccion(contratoId: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  // FB-460: «reemplaza» = la liquidación que se está modificando
  const reemplaza = Number(f.get("reemplaza")) || null;
  const r = await guardarLiquidacion(contratoId, Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])), u.id, reemplaza);
  if (!r.ok) redirect(`/planta/contratos/${contratoId}?error=${encodeURIComponent(r.error)}${reemplaza ? `&modificar=${reemplaza}` : ""}`);
  await revalorizarCosechas(); // FB-280: el ingreso de la cosecha sale de lo liquidado
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${contratoId}?ok=${reemplaza ? "liquidacion-modificada" : "liquidacion"}`);
}

export async function anularLiquidacionAccion(id: number, contratoId: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await anularLiquidacion(id, String(f.get("motivo") ?? ""), u.id);
  if (r.ok) await revalorizarCosechas(); // FB-280
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${contratoId}${r.ok ? "?ok=liquidacionAnulada" : `?error=${encodeURIComponent(r.error)}`}`);
}

/** FB-265: desde Liquidaciones del comprador, ir a cargar una en la ficha del contrato elegido. */
export async function irALiquidarAccion(f: FormData) {
  await requerirPermiso("planta.editar");
  const id = Number(f.get("contratoId"));
  redirect(Number.isInteger(id) && id > 0 ? `/planta/contratos/${id}?liquidar=1#liquidaciones` : "/planta/liquidaciones");
}

/** FB-289: aplicar un egreso pendiente al contrato elegido (o quitarlo de un contrato). */
export async function aplicarEgresoAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const egresoId = Number(f.get("egresoId")), contratoId = Number(f.get("contratoId"));
  const volver = String(f.get("volver") ?? "/planta/contratos");
  if (!contratoId) redirect(`${volver}${volver.includes("?") ? "&" : "?"}error=${encodeURIComponent("Elegí el contrato")}#pendientes`);
  const tTxt = String(f.get("toneladas") ?? "").trim().replace(/\s/g, "");
  const tNum = tTxt ? Number(tTxt.includes(",") ? tTxt.replace(/\./g, "").replace(",", ".") : tTxt) : null;
  if (tTxt && !(tNum! > 0)) redirect(`${volver}${volver.includes("?") ? "&" : "?"}error=${encodeURIComponent("Revisá las toneladas")}#pendientes`);
  const r = await aplicarEgreso(egresoId, contratoId, u.id, tNum ? new Decimal(tNum) : null);
  if (!r.ok) redirect(`${volver}${volver.includes("?") ? "&" : "?"}error=${encodeURIComponent(r.error)}#pendientes`);
  await revalorizarCosechas();
  revalidatePath("/planta/contratos"); revalidatePath("/planta/egresos");
  const t = (x: { toFixed(n: number): string }) => x.toFixed(3).replace(/\.?0+$/, "").replace(".", ",");
  redirect(`${volver}${volver.includes("?") ? "&" : "?"}ok=${encodeURIComponent(`Aplicadas ${t(r.aplicado)} t al contrato${r.pendiente.gt(0) ? `; quedan ${t(r.pendiente)} t pendientes (no entran en su saldo)` : ""}.`)}#pendientes`);
}

export async function desaplicarEgresoAccion(egresoId: number, contratoId: number) {
  const u = await requerirPermiso("planta.editar");
  const r = await desaplicarEgreso(egresoId, contratoId, u.id);
  if (!r.ok) redirect(`/planta/contratos/${contratoId}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas();
  revalidatePath("/planta/contratos"); revalidatePath("/planta/egresos");
  redirect(`/planta/contratos/${contratoId}?ok=desaplicado`);
}
