"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionKm, prepararImportacionKm, MAX_FILAS_KM, type FilaKm, type PreviaKm, type ResultadoKm } from "@/lib/flota/kmMensual";

export type EstadoKm = { error?: string; errores?: string[]; previa?: PreviaKm; archivo?: string; resultado?: ResultadoKm } | undefined;

export async function revisarKmAccion(_p: EstadoKm, f: FormData): Promise<EstadoKm> {
  try {
    await requerirPermiso("km_equipos.editar");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionKm(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Km"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarKmAccion(_p: EstadoKm, f: FormData): Promise<EstadoKm> {
  try {
    const u = await requerirPermiso("km_equipos.editar");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaKm[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_KM) return { error: `Máximo ${MAX_FILAS_KM} filas por importación` };
    const r = await confirmarImportacionKm(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "km_equipos", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/km-equipos");
    revalidatePath("/rentabilidad-flota");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
