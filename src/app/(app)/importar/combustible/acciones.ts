"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionCombustible, prepararImportacionCombustible, MAX_FILAS_COMBUSTIBLE, type FilaCombustible, type PreviaCombustible, type ResultadoCombustible } from "@/lib/flota/importarCombustible";

export type EstadoCombustible = { error?: string; errores?: string[]; previa?: PreviaCombustible; archivo?: string; resultado?: ResultadoCombustible } | undefined;

export async function revisarCombustibleAccion(_p: EstadoCombustible, f: FormData): Promise<EstadoCombustible> {
  try {
    await requerirPermiso("combustible.importar");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionCombustible(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Combustible"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarCombustibleAccion(_p: EstadoCombustible, f: FormData): Promise<EstadoCombustible> {
  try {
    const u = await requerirPermiso("combustible.importar");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaCombustible[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_COMBUSTIBLE) return { error: `Máximo ${MAX_FILAS_COMBUSTIBLE} filas por importación` };
    const r = await confirmarImportacionCombustible(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "combustible", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/flota/combustible");
    revalidatePath("/resultado-camiones");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
