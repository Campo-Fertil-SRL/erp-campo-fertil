"use server";
// FB-314: acciones del acopio de combustible.
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { confirmarImportacionCargas, prepararImportacionCargas, type FilaCarga } from "@/lib/flota/importarCargas";
import { ajusteAcopio, anularMovimientoAcopio, borrarAcopio, borrarMovimientosAcopio, cambiarTipoAcopio, corregirMovimientoAcopio, crearAcopio, ingresoAcopio, salidaAcopio } from "@/lib/flota/acopio";

export type EstadoAcopio = { ok?: boolean; mensaje?: string; error?: string; valores?: Record<string, string> } | undefined;
const valoresDe = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).trim()])) as Record<string, string>;

async function conPermiso(p: string) {
  try { return await requerirPermiso(p); } catch (e) { return (e as Error).message; }
}

export async function crearAcopioAccion(_p: EstadoAcopio, f: FormData): Promise<EstadoAcopio> {
  const v = valoresDe(f), u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u, valores: v };
  const r = await crearAcopio(v, u.id);
  if (!r.ok) return { error: r.error, valores: v };
  revalidatePath("/flota/acopios");
  return { ok: true, mensaje: "Acopio creado." };
}

export async function movimientoAcopioAccion(_p: EstadoAcopio, f: FormData): Promise<EstadoAcopio> {
  const v = valoresDe(f), u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u, valores: v };
  const acopioId = Number(v.acopioId);
  // FB-340: corrección de un movimiento cargado mal (se anula el original y queda el corregido)
  if (v.corrigeId) {
    const c = await corregirMovimientoAcopio(Number(v.corrigeId), v, u.id);
    if (!c.ok) return { error: c.error, valores: v };
    revalidatePath(`/flota/acopios/${acopioId}`); revalidatePath("/flota/acopios"); revalidatePath("/flota/combustible");
    return { ok: true, mensaje: `Movimiento corregido.${c.aviso ? ` ${c.aviso}` : ""}` };
  }
  const r = v.tipo === "INGRESO" ? await ingresoAcopio(acopioId, v, u.id) : v.tipo === "SALIDA" ? await salidaAcopio(acopioId, v, u.id) : v.tipo === "AJUSTE" ? await ajusteAcopio(acopioId, v, u.id) : { ok: false as const, error: "Movimiento inválido" };
  if (!r.ok) return { error: r.error, valores: v };
  revalidatePath(`/flota/acopios/${acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
  const aviso = "aviso" in r && r.aviso ? ` ${r.aviso}` : "";
  return { ok: true, mensaje: (v.tipo === "INGRESO" ? "Ingreso registrado." : v.tipo === "SALIDA" ? "Salida registrada." : "Ajuste registrado.") + aviso };
}

export async function anularMovimientoAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await anularMovimientoAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath(`/flota/acopios/${r.acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
}

/** FB-339: borrar un acopio sin movimientos. */
export async function borrarAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await borrarAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/flota/acopios");
}
/** FB-339: tanque ↔ cisterna. */
export async function cambiarTipoAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.crear");
  const r = await cambiarTipoAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/flota/acopios");
}

// FB-379: carga masiva de las cargas del resumen del proveedor (PDF)
export type EstadoImportCargas = { error?: string; filas?: FilaCarga[]; resultado?: string } | undefined;

export async function revisarCargasAccion(acopioId: number, _p: EstadoImportCargas, f: FormData): Promise<EstadoImportCargas> {
  const u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u };
  if (u.rolCodigo !== "ADMINISTRADOR") return { error: "Solo un administrador puede importar el PDF" }; // FB-392
  const archivo = f.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí el PDF con las cargas" };
  if (archivo.size > 10 * 1024 * 1024) return { error: "El archivo supera los 10 MB" };
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(await archivo.arrayBuffer()));
    const { text } = await extractText(pdf, { mergePages: true });
    const r = await prepararImportacionCargas(acopioId, Array.isArray(text) ? text.join("\n") : text);
    return "error" in r ? { error: r.error } : { filas: r.filas };
  } catch (e) {
    return { error: `No se pudo leer el PDF: ${(e as Error).message}` };
  }
}

export async function confirmarCargasAccion(acopioId: number, _p: EstadoImportCargas, f: FormData): Promise<EstadoImportCargas> {
  const u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u };
  if (u.rolCodigo !== "ADMINISTRADOR") return { error: "Solo un administrador puede importar el PDF" }; // FB-392
  let filas: FilaCarga[];
  try { filas = JSON.parse(String(f.get("filas") ?? "[]")); } catch { return { error: "Datos inválidos" }; }
  if (!Array.isArray(filas) || filas.length > 2000) return { error: "Datos inválidos" };
  const r = await confirmarImportacionCargas(acopioId, filas, { porCanje: f.get("porCanje") === "1", proveedorId: String(f.get("proveedorId") ?? "") }, u.id);
  if (!r.ok) return { error: r.error, filas };
  revalidatePath(`/flota/acopios/${acopioId}`); revalidatePath("/flota/acopios"); revalidatePath("/flota/combustible"); revalidatePath("/flota/canjes");
  return { resultado: `Registradas ${r.hechas} cargas.${r.errores.length ? ` No se pudieron (${r.errores.length}): ${r.errores.join(" · ")}` : ""}` };
}

/** FB-387: borrar definitivamente movimientos elegidos (solo administradores). */
export async function borrarMovimientosAcopioAccion(acopioId: number, ids: number[]) {
  const u = await requerirPermiso("combustible.anular");
  if (u.rolCodigo !== "ADMINISTRADOR") throw new Error("Solo un administrador puede borrar definitivamente");
  const r = await borrarMovimientosAcopio(ids.filter((i) => Number.isInteger(i)), u.id);
  revalidatePath(`/flota/acopios/${acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
  return r;
}
