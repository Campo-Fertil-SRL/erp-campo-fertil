"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionViajes, prepararImportacionViajes, MAX_FILAS_VIAJES, type FilaViaje, type PreviaViajes, type ResultadoViajes } from "@/lib/viajes/importar";

export type EstadoViajes = { error?: string; errores?: string[]; previa?: PreviaViajes; archivo?: string; resultado?: ResultadoViajes } | undefined;

export async function revisarViajesAccion(_p: EstadoViajes, f: FormData): Promise<EstadoViajes> {
  try {
    await requerirPermiso("viajes.crear");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionViajes(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Viajes"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarViajesAccion(_p: EstadoViajes, f: FormData): Promise<EstadoViajes> {
  try {
    const u = await requerirPermiso("viajes.crear");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaViaje[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_VIAJES) return { error: `Máximo ${MAX_FILAS_VIAJES} filas por importación` };
    const r = await confirmarImportacionViajes(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "viajes", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/viajes");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
