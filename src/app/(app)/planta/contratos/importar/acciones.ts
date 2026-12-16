"use server";
import { revalidatePath } from "next/cache";
import readXlsxFile from "read-excel-file/node";
import { requerirPermiso } from "@/lib/auth";
import { confirmarImportacionContratos, leerPlanillaContratos, prepararImportacionContratos, type FilaContrato, type MapasContratos } from "@/lib/planta/importarContratos";

export type EstadoRevision = { error?: string; datos?: Awaited<ReturnType<typeof prepararImportacionContratos>> & { leidas: string[]; ignoradas: string[] } } | undefined;
export type EstadoConfirmacion = { error?: string; resultado?: { hechas: number; errores: string[]; avisos: string[] } } | undefined;

async function conPermiso() {
  try { return await requerirPermiso("planta.crear"); } catch (e) { return (e as Error).message; }
}

/** FB-435: lee la planilla de contratos y arma la revisión. */
export async function revisarContratosAccion(_p: EstadoRevision, f: FormData): Promise<EstadoRevision> {
  const u = await conPermiso();
  if (typeof u === "string") return { error: u };
  const archivo = f.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí la planilla (.xlsx)" };
  if (archivo.size > 15 * 1024 * 1024) return { error: "El archivo supera los 15 MB" };
  try {
    const hojas = (await (readXlsxFile as unknown as (b: Buffer, o: object) => Promise<unknown>)(Buffer.from(await archivo.arrayBuffer()), { getSheets: true })) as Parameters<typeof leerPlanillaContratos>[0];
    const { filas, leidas, ignoradas } = leerPlanillaContratos(hojas);
    if (!filas.length) return { error: "No se encontraron contratos en la planilla (hojas con las columnas Nro. Negocio, Contrato Corr. y Comprador)" };
    if (filas.length > 2000) return { error: "La planilla tiene más de 2000 contratos: dividila" };
    return { datos: { ...(await prepararImportacionContratos(filas)), leidas, ignoradas } };
  } catch (e) {
    return { error: `No se pudo leer la planilla: ${(e as Error).message}` };
  }
}

/** FB-435: guarda los contratos con lo elegido (vuelve a validar todo). */
export async function confirmarContratosAccion(_p: EstadoConfirmacion, f: FormData): Promise<EstadoConfirmacion> {
  const u = await conPermiso();
  if (typeof u === "string") return { error: u };
  let datos: { filas: FilaContrato[]; mapas: MapasContratos; omitir: number[] };
  try { datos = JSON.parse(String(f.get("datos") ?? "")); } catch { return { error: "Datos inválidos" }; }
  if (!Array.isArray(datos?.filas) || datos.filas.length > 2000 || !datos.mapas?.cereales || !datos.mapas?.compradores) return { error: "Datos inválidos" };
  const r = await confirmarImportacionContratos(datos.filas, datos.mapas, datos.omitir ?? [], u.id);
  revalidatePath("/planta/contratos");
  return { resultado: r };
}
