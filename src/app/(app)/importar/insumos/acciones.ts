"use server";
// FB-308: importación de insumos con stock por depósito y precios.
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { redirect } from "next/navigation";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { borrarStockInsumos } from "@/lib/agro/borrarStockInsumos";
import { confirmarImportacionInsumos, prepararImportacionInsumos, type FilaInsumo, type PreviaInsumos, type ResultadoInsumos } from "@/lib/agro/importarInsumos";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";

export type EstadoInsumos = { error?: string; errores?: string[]; previa?: PreviaInsumos; archivo?: string; resultado?: ResultadoInsumos } | undefined;

export async function revisarInsumosAccion(_p: EstadoInsumos, f: FormData): Promise<EstadoInsumos> {
  try {
    await requerirPermiso("insumos.crear");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) throw new Error("Elegí un archivo de Excel (.xlsx) o CSV");
    if (archivo.size > 5 * 1024 * 1024) throw new Error("El archivo supera los 5 MB");
    const matriz = await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Insumos");
    return { previa: await prepararImportacionInsumos(matriz), archivo: archivo.name };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function confirmarInsumosAccion(_p: EstadoInsumos, f: FormData): Promise<EstadoInsumos> {
  try {
    const u = await requerirPermiso("insumos.crear");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaInsumo[];
    if (!Array.isArray(filas) || !filas.length) throw new Error("No hay filas para importar");
    if (filas.length > MAX_FILAS_CAMPOS_LOTES) throw new Error(`Máximo ${MAX_FILAS_CAMPOS_LOTES} filas por importación`);
    // El stock se toca solo si además puede ajustar stock
    if (filas.some((x) => x.cantidades?.length)) await requerirPermiso("stock.crear");
    const r = await confirmarImportacionInsumos(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "insumos", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/insumos");
    revalidatePath("/stock");
    return { resultado: r.r };
  } catch (e) { return { error: (e as Error).message }; }
}

/** FB-336: borrar el stock de los insumos (solo Administrador; se confirma escribiendo la cantidad de insumos). */
export async function borrarStockInsumosAccion(f: FormData) {
  const u = await requerirPermiso(["insumos.crear"]);
  const volver = (m: string) => redirect(`/importar/insumos?borrado=${encodeURIComponent(m)}#borrar-stock`);
  if (u.rolCodigo !== "ADMINISTRADOR") return volver("Error: solo un administrador puede borrar el stock");
  const esperados = Number(String(f.get("esperados") ?? ""));
  if (!Number.isInteger(esperados) || String(f.get("confirmacion") ?? "").trim() !== String(esperados)) return volver("Error: para confirmar, escribí la cantidad de insumos");
  const r = await borrarStockInsumos(esperados, u.id);
  return volver(r.ok ? `Se borró el stock de ${r.insumos} insumos (${r.movimientos} movimientos). Ya podés volver a importar el inventario.` : `Error: ${r.error}`);
}
