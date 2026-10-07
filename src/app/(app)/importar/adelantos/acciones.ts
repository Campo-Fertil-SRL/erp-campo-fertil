"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import { confirmarImportacionAdelantos, prepararImportacionAdelantos, MAX_FILAS_ADELANTOS, type FilaAdelanto, type PreviaAdelantos, type ResultadoAdelantos } from "@/lib/choferes/importarAdelantos";

export type EstadoAdelantos = { error?: string; errores?: string[]; previa?: PreviaAdelantos; archivo?: string; resultado?: ResultadoAdelantos } | undefined;

export async function revisarAdelantosAccion(_p: EstadoAdelantos, f: FormData): Promise<EstadoAdelantos> {
  try {
    await requerirPermiso("adelantos.crear");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > 5 * 1024 * 1024) return { error: "El archivo supera los 5 MB" };
    const previa = await prepararImportacionAdelantos(await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), "Adelantos"));
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarAdelantosAccion(_p: EstadoAdelantos, f: FormData): Promise<EstadoAdelantos> {
  try {
    const u = await requerirPermiso("adelantos.crear");
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as FilaAdelanto[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS_ADELANTOS) return { error: `Máximo ${MAX_FILAS_ADELANTOS} filas por importación` };
    const r = await confirmarImportacionAdelantos(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "adelantos", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/adelantos");
    revalidatePath("/cuenta-corriente-choferes");
    return { resultado: r.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
