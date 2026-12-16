"use server";
// FB-314: acciones del acopio de combustible.
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { confirmarImportacionCargas, facturasPorPosicion, prepararImportacionCargas, type FilaCarga, type ItemPdf } from "@/lib/flota/importarCargas";
import { ajusteAcopio, anularMovimientoAcopio, asignarFactura, borrarAcopio, borrarMovimientosAcopio, completarRemito, insumoAcopio, cambiarTipoAcopio, corregirMovimientoAcopio, crearAcopio, ingresoAcopio, proveedorAcopio, salidaAcopio } from "@/lib/flota/acopio";
import { redirect } from "next/navigation";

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
  // FB-402: otro insumo (urea, agua destilada…): gasto del equipo
  const r = v.tipo === "SALIDA" && v.producto === "OTRO" ? await insumoAcopio(acopioId, v, u.id) : v.tipo === "INGRESO" ? await ingresoAcopio(acopioId, v, u.id) : v.tipo === "SALIDA" ? await salidaAcopio(acopioId, v, u.id) : v.tipo === "AJUSTE" ? await ajusteAcopio(acopioId, v, u.id) : { ok: false as const, error: "Movimiento inválido" };
  if (!r.ok) return { error: r.error, valores: v };
  revalidatePath(`/flota/acopios/${acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
  const aviso = "aviso" in r && r.aviso ? ` ${r.aviso}` : "";
  return { ok: true, mensaje: (v.tipo === "SALIDA" && v.producto === "OTRO" ? "Insumo registrado como gasto del equipo." : v.tipo === "INGRESO" ? "Ingreso registrado." : v.tipo === "SALIDA" ? "Salida registrada." : "Ajuste registrado.") + aviso };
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

/** FB-431: el proveedor del acopio (sus movimientos lo llevan sin pedirlo). */
export async function proveedorAcopioAccion(id: number, f: FormData) {
  const u = await requerirPermiso("combustible.crear");
  const r = await proveedorAcopio(id, String(f.get("proveedorId") ?? ""), u.id);
  revalidatePath(`/flota/acopios/${id}`);
  if (!r.ok) throw new Error(r.error);
  redirect(`/flota/acopios/${id}`);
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
    // FB-401: posición de cada texto, para repartir los números de factura de las celdas combinadas
    const paginas: ItemPdf[][] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      paginas.push(tc.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ s: i.str, x: i.transform[4] as number, y: i.transform[5] as number }] : [])));
    }
    const r = await prepararImportacionCargas(acopioId, Array.isArray(text) ? text.join("\n") : text, facturasPorPosicion(paginas));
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

/** FB-404: asignar el N° de factura a las cargas tildadas. */
export async function asignarFacturaAccion(acopioId: number, ids: number[], factura: string) {
  const u = await requerirPermiso("combustible.crear");
  const r = await asignarFactura(ids.filter((i) => Number.isInteger(i)), factura, u.id);
  revalidatePath(`/flota/acopios/${acopioId}`); revalidatePath("/flota/canjes");
  return `${factura.trim() ? `Factura ${factura.trim().toUpperCase()} asignada a` : "Factura quitada de"} ${r.asignadas} carga(s).${r.errores.length ? ` No se pudo: ${r.errores.join(" · ")}` : ""}`;
}

/** FB-432: los remitos de varias cargas a la vez (cada una con el suyo). */
export async function completarRemitosAccion(acopioId: number, items: { id: number; remito: string }[]) {
  const u = await requerirPermiso("combustible.crear");
  let hechos = 0;
  const errores: string[] = [];
  for (const it of items.filter((x) => Number.isInteger(x.id))) {
    const r = await completarRemito(it.id, it.remito, u.id);
    if (r.ok && r.acopioId === acopioId) hechos++; else if (!r.ok) errores.push(r.error);
  }
  revalidatePath(`/flota/acopios/${acopioId}`);
  return `Remito guardado en ${hechos} carga(s).${errores.length ? ` No se pudo: ${errores.join(" · ")}` : ""}`;
}

/** FB-403: completar el remito de una carga. */
export async function completarRemitoAccion(acopioId: number, id: number, remito: string) {
  const u = await requerirPermiso("combustible.crear");
  const r = await completarRemito(id, remito, u.id);
  revalidatePath(`/flota/acopios/${acopioId}`); revalidatePath("/flota/canjes");
  return r.ok ? "Remito guardado." : `Error: ${r.error}`;
}
