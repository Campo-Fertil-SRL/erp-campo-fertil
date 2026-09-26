"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { confirmarImportacion, leerArchivo, prepararImportacion, MAX_FILAS, type Previa, type ResultadoImportacion } from "@/lib/importacion";
import { auditar } from "@/lib/auditoria";

export type EstadoImportacion = { error?: string; previa?: Previa; archivo?: string; resultado?: ResultadoImportacion } | undefined;

const MAX_BYTES = 5 * 1024 * 1024;

export async function revisarArchivoAccion(slug: string, _p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const def = obtenerEntidad(slug);
  if (!def) return { error: "Módulo inexistente" };
  try {
    await requerirPermiso(permisoDe(def, "crear"));
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > MAX_BYTES) return { error: "El archivo supera los 5 MB" };
    const matriz = await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()));
    return { previa: await prepararImportacion(def, matriz), archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarImportacionAccion(slug: string, _p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const def = obtenerEntidad(slug);
  if (!def) return { error: "Módulo inexistente" };
  try {
    const u = await requerirPermiso(permisoDe(def, "crear"));
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as { n: number; valores: Record<string, string> }[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS) return { error: `Máximo ${MAX_FILAS} filas por importación` };
    const resultado = await confirmarImportacion(def, filas, u.id);
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: def.slug, despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, creados: resultado.creados, conError: resultado.errores.length } });
    revalidatePath(`/${slug}`);
    return { resultado };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
