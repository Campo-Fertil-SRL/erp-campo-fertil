"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionGastos, prepararImportacionGastos, MAX_FILAS_GASTOS, type FilaGasto, type PreviaGastos, type ResultadoGastos } from "@/lib/flota/importarGastos";

export type EstadoGastos = { error?: string; errores?: string[]; previa?: PreviaGastos; archivo?: string; resultado?: ResultadoGastos } | undefined;

export async function revisarGastosAccion(_p: EstadoGastos, f: FormData): Promise<EstadoGastos> {
  try {
    await requerirPermiso("gastos_flota.crear");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionGastos(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Gastos"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarGastosAccion(_p: EstadoGastos, f: FormData): Promise<EstadoGastos> {
  try {
    const u = await requerirPermiso("gastos_flota.crear");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaGasto[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_GASTOS) return { error: `Máximo ${MAX_FILAS_GASTOS} filas por importación` };
    const r = await confirmarImportacionGastos(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "gastos_flota", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/gastos-flota");
    revalidatePath("/rentabilidad-flota");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
