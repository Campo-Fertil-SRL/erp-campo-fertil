"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { leerArchivo } from "@/lib/importacion";
import {
  confirmarImportacionCamposNuevos, confirmarImportacionLotes, prepararImportacionCamposNuevos, prepararImportacionLotes, MAX_FILAS_CAMPOS_LOTES,
  type FilaCampoNuevo, type FilaLote, type PreviaCamposNuevos, type PreviaLotes, type ResultadoCamposNuevos, type ResultadoLotes,
} from "@/lib/agro/importarCamposLotes";
import { confirmarImportacionLotesSueltos, prepararImportacionLotesSueltos, type FilaLoteSuelto, type PreviaLotesSueltos, type ResultadoLotesSueltos } from "@/lib/agro/lotesCampos";

export type EstadoAgro = { error?: string; errores?: string[]; previa?: PreviaCamposNuevos | PreviaLotes; archivo?: string; resultado?: ResultadoCamposNuevos | ResultadoLotes } | undefined;

async function archivoDe(f: FormData, hoja: string) {
  const archivo = f.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) throw new Error("Elegí un archivo de Excel (.xlsx) o CSV");
  if (archivo.size > 5 * 1024 * 1024) throw new Error("El archivo supera los 5 MB");
  return { nombre: archivo.name, matriz: await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), hoja) };
}
function filasDe<T>(f: FormData): T[] {
  const filas = JSON.parse(String(f.get("filas") ?? "[]")) as T[];
  if (!Array.isArray(filas) || !filas.length) throw new Error("No hay filas para importar");
  if (filas.length > MAX_FILAS_CAMPOS_LOTES) throw new Error(`Máximo ${MAX_FILAS_CAMPOS_LOTES} filas por importación`);
  return filas;
}

export async function revisarCamposAccion(_p: EstadoAgro, f: FormData): Promise<EstadoAgro> {
  try {
    await requerirPermiso("campos.crear");
    const a = await archivoDe(f, "Campos");
    return { previa: await prepararImportacionCamposNuevos(a.matriz), archivo: a.nombre };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function confirmarCamposAccion(_p: EstadoAgro, f: FormData): Promise<EstadoAgro> {
  try {
    const u = await requerirPermiso("campos.crear");
    const filas = filasDe<FilaCampoNuevo>(f);
    const r = await confirmarImportacionCamposNuevos(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "campos", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/campos");
    return { resultado: r.r };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function revisarLotesAccion(_p: EstadoAgro, f: FormData): Promise<EstadoAgro> {
  try {
    await requerirPermiso("lotes.crear");
    const a = await archivoDe(f, "Lotes por campaña");
    return { previa: await prepararImportacionLotes(a.matriz), archivo: a.nombre };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function confirmarLotesAccion(_p: EstadoAgro, f: FormData): Promise<EstadoAgro> {
  try {
    const u = await requerirPermiso("lotes.crear");
    const filas = filasDe<FilaLote>(f);
    const r = await confirmarImportacionLotes(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "lotes", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/campos");
    revalidatePath("/siembras");
    return { resultado: r.r };
  } catch (e) { return { error: (e as Error).message }; }
}

// ─── FB-162: lotes sin campaña, eligiendo a qué campo corresponde cada uno ───
export type EstadoLotesSueltos = { error?: string; errores?: string[]; previa?: PreviaLotesSueltos; archivo?: string; resultado?: ResultadoLotesSueltos } | undefined;

export async function revisarLotesSueltosAccion(_p: EstadoLotesSueltos, f: FormData): Promise<EstadoLotesSueltos> {
  try {
    await requerirPermiso("lotes.crear");
    const a = await archivoDe(f, "Lotes");
    return { previa: await prepararImportacionLotesSueltos(a.matriz), archivo: a.nombre };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function confirmarLotesSueltosAccion(_p: EstadoLotesSueltos, f: FormData): Promise<EstadoLotesSueltos> {
  try {
    const u = await requerirPermiso("lotes.crear");
    const filas = filasDe<FilaLoteSuelto>(f);
    const r = await confirmarImportacionLotesSueltos(filas, u.id);
    if (!r.ok) return { error: "No se guardó nada: hay filas con errores.", errores: r.errores };
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: "lotes", despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, ...r.r } });
    revalidatePath("/lotes");
    revalidatePath("/campos");
    return { resultado: r.r };
  } catch (e) { return { error: (e as Error).message }; }
}
