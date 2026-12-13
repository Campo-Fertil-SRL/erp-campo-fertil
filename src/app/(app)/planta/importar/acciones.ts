"use server";
import { revalidatePath } from "next/cache";
import readXlsxFile from "read-excel-file/node";
import { requerirPermiso } from "@/lib/auth";
import { confirmarImportacionPlanta, leerPlanillaPlanta, prepararImportacionPlanta, type FilaPlanilla, type Mapas, type TipoPlanilla } from "@/lib/planta/importarPlanta";

export type EstadoRevision = { error?: string; datos?: Awaited<ReturnType<typeof prepararImportacionPlanta>> & { ignoradas: string[] } } | undefined;
export type EstadoConfirmacion = { error?: string; resultado?: { hechas: number; errores: string[]; avisos: string[] } } | undefined;

async function conPermiso() {
  try { return await requerirPermiso("planta.crear"); } catch (e) { return (e as Error).message; }
}

/** FB-413: lee la planilla y arma la revisión. */
export async function revisarPlanillaAccion(tipo: TipoPlanilla, _p: EstadoRevision, f: FormData): Promise<EstadoRevision> {
  const u = await conPermiso();
  if (typeof u === "string") return { error: u };
  const archivo = f.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí la planilla (.xlsx)" };
  if (archivo.size > 15 * 1024 * 1024) return { error: "El archivo supera los 15 MB" };
  try {
    const hojas = (await (readXlsxFile as unknown as (b: Buffer, o: object) => Promise<unknown>)(Buffer.from(await archivo.arrayBuffer()), { getSheets: true })) as Parameters<typeof leerPlanillaPlanta>[0];
    const { filas, ignoradas } = await leerPlanillaPlanta(hojas, tipo);
    if (!filas.length) return { error: `No se encontraron ${tipo === "ingreso" ? "ingresos" : "egresos"} en la planilla (hojas por cereal con columnas Fecha y CTG)${ignoradas.length ? `. ${ignoradas.join(" · ")}` : ""}` };
    if (filas.length > 3000) return { error: "La planilla tiene más de 3000 renglones: dividila" };
    return { datos: { ...(await prepararImportacionPlanta(tipo, filas)), ignoradas } };
  } catch (e) {
    return { error: `No se pudo leer la planilla: ${(e as Error).message}` };
  }
}

/** FB-413: guarda los renglones con lo elegido (vuelve a validar todo). */
export async function confirmarPlanillaAccion(tipo: TipoPlanilla, _p: EstadoConfirmacion, f: FormData): Promise<EstadoConfirmacion> {
  const u = await conPermiso();
  if (typeof u === "string") return { error: u };
  let datos: { filas: FilaPlanilla[]; mapas: Mapas; omitir: number[] };
  try { datos = JSON.parse(String(f.get("datos") ?? "")); } catch { return { error: "Datos inválidos" }; }
  if (!Array.isArray(datos?.filas) || datos.filas.length > 3000) return { error: "Datos inválidos" };
  const r = await confirmarImportacionPlanta(tipo, datos.filas, datos.mapas, datos.omitir ?? [], u.id);
  revalidatePath("/planta"); revalidatePath("/planta/egresos"); revalidatePath("/planta/importar"); revalidatePath("/planta/stock");
  return { resultado: r };
}
