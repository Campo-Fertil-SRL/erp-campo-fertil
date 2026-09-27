"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionCampos, prepararImportacionCampos, MAX_FILAS_CAMPOS, type FilaCampo, type PreviaCampos, type ResultadoCampos } from "@/lib/agro/importarCampos";

export type EstadoCampos = { error?: string; errores?: string[]; previa?: PreviaCampos; archivo?: string; resultado?: ResultadoCampos } | undefined;
const PERMISOS = ["campos.crear", "lotes.crear", "siembras.crear"];

export async function revisarCamposAccion(_p: EstadoCampos, f: FormData): Promise<EstadoCampos> {
  try {
    for (const p of PERMISOS) await requerirPermiso(p);
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionCampos(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Campos y lotes"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarCamposAccion(_p: EstadoCampos, f: FormData): Promise<EstadoCampos> {
  try {
    let u = null;
    for (const p of PERMISOS) u = await requerirPermiso(p);
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaCampo[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_CAMPOS) return { error: `Máximo ${MAX_FILAS_CAMPOS} filas por importación` };
    const r = await confirmarImportacionCampos(filas, u!.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u!.id, operacion: "IMPORTAR", modulo: "campos", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/campos");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
