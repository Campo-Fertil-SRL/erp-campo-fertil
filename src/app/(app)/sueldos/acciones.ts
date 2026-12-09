"use server";
// FB-350: acciones de Sueldos.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { leerArchivo } from "@/lib/importacion";
import { errorCuentasFormulario } from "@/lib/finanzas/accesoCuentas";
import { confirmarImportacionSueldos, prepararImportacionSueldos, type FilaSueldo, type PreviaSueldos } from "@/lib/sueldos/importar";
import { anularAdelantoSueldo, anularPagoSueldo, cargarPlus, crearAdelantoSueldo, editarEmpleado, guardarPorcentajes, pagarSueldos, recalcularPlus } from "@/lib/sueldos/sueldos";

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const refrescar = () => { revalidatePath("/sueldos"); revalidatePath("/tesoreria"); };
const ir = (url: string, r: { ok: boolean; error?: string }, ok: string) => redirect(`${url}${url.includes("?") ? "&" : "?"}${r.ok ? `ok=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);

export type EstadoImportacion = { error?: string; previa?: PreviaSueldos } | undefined;

export async function revisarResumenAccion(_p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  try {
    await requerirPermiso("sueldos.importar");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí el resumen del contador (.xlsx)" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const matriz = await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()));
    return { previa: await prepararImportacionSueldos(matriz, { archivo: archivo.name, razonSocialId: Number(g(f, "razonSocialId")) || null, periodo: g(f, "periodo") || null }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarResumenAccion(_p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const u = await requerirPermiso("sueldos.importar");
  let filas: FilaSueldo[];
  try { filas = JSON.parse(g(f, "filas")); } catch { return { error: "Datos inválidos" }; }
  if (!Array.isArray(filas) || filas.length > 2000) return { error: "Datos inválidos" };
  const r = await confirmarImportacionSueldos({ razonSocialId: Number(g(f, "razonSocialId")), periodo: g(f, "periodo"), archivo: g(f, "archivo"), filas }, u.id);
  if (!r.ok) return { error: r.error };
  refrescar();
  redirect(`/sueldos/${r.periodoId}?ok=${encodeURIComponent(`Resumen importado: ${filas.length} empleados (${r.nuevos} nuevos)`)}`);
}

export async function cargarPlusAccion(lineaId: number, periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await cargarPlus(lineaId, g(f, "plus"), u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, "Plus guardado");
}

export async function recalcularPlusAccion(periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  await recalcularPlus(periodoId, f.get("todos") === "1", u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, { ok: true }, "Plus recalculado");
}

export async function pagarAccion(periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.liquidar");
  const ec = await errorCuentasFormulario(u, f);
  if (ec) ir(`/sueldos/${periodoId}`, { ok: false, error: ec }, "");
  const items = [...f.entries()].filter(([k]) => k.startsWith("pagar_")).map(([k, v]) => ({ lineaId: Number(k.slice(6)), importe: String(v).trim() })).filter((i) => i.lineaId && i.importe && f.get(`sel_${i.lineaId}`) === "1");
  const r = await pagarSueldos({ fecha: g(f, "fecha"), cuentaId: g(f, "cuentaId"), descripcion: g(f, "descripcion"), items }, u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, `Pago registrado (${items.length} empleado${items.length === 1 ? "" : "s"})`);
}

export async function anularPagoAccion(pagoId: number, volver: string, f: FormData) {
  const u = await requerirPermiso("sueldos.anular");
  const r = await anularPagoSueldo(pagoId, g(f, "motivo"), u.id);
  refrescar();
  ir(volver, r, "Pago anulado: el importe volvió a quedar pendiente");
}

export async function crearAdelantoAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.crear");
  const ec = await errorCuentasFormulario(u, f);
  if (ec) ir("/sueldos/adelantos", { ok: false, error: ec }, "");
  const r = await crearAdelantoSueldo({ empleadoId: g(f, "empleadoId"), fecha: g(f, "fecha"), periodo: g(f, "periodo"), importe: g(f, "importe"), concepto: g(f, "concepto"), cuentaId: g(f, "cuentaId") }, u.id);
  refrescar();
  ir("/sueldos/adelantos", r, "Adelanto registrado");
}

export async function anularAdelantoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("sueldos.anular");
  const r = await anularAdelantoSueldo(id, g(f, "motivo"), u.id);
  refrescar();
  ir("/sueldos/adelantos", r, "Adelanto anulado");
}

export async function guardarPorcentajesAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const periodo = g(f, "periodo");
  const valores = Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("pct_")).map(([k, v]) => [k.slice(4), String(v)]));
  const r = await guardarPorcentajes(periodo, valores, u.id);
  refrescar();
  ir(`/sueldos/convenios?mes=${periodo}`, r, "Porcentajes guardados. Si el mes ya estaba importado, recalculá el Plus en ese mes.");
}

export async function editarEmpleadoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await editarEmpleado(id, { area: g(f, "area"), esChofer: f.get("esChofer") === "1", banco: g(f, "banco"), cbu: g(f, "cbu"), observaciones: g(f, "observaciones"), activo: f.get("activo") === "1" }, u.id);
  refrescar();
  ir(r.ok ? "/sueldos/empleados" : `/sueldos/empleados/${id}`, r, "Empleado guardado");
}
