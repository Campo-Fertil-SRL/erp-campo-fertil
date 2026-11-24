"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { agregarFijacion, anularContratoCereal, anularLiquidacion, guardarLiquidacion, cancelarSaldo, guardarContratoCereal, reabrirSaldo, quitarFijacion, revalorizarCosechas, type EntradaContratoCereal } from "@/lib/planta/contratos";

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
  const r = await guardarLiquidacion(contratoId, Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])), u.id);
  if (!r.ok) redirect(`/planta/contratos/${contratoId}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas(); // FB-280: el ingreso de la cosecha sale de lo liquidado
  revalidatePath("/planta/contratos");
  redirect(`/planta/contratos/${contratoId}?ok=liquidacion`);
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
