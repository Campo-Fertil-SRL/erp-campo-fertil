"use server";
import { requerirPermiso } from "@/lib/auth";
import { traerCartaPorte, type ResultadoArca } from "@/lib/arca/cartaPorte";

/** FB-285: trae de ARCA los datos de la carta de porte de ese CTG para completar un ingreso o un egreso de planta. */
export async function traerArcaAccion(ctg: string, uso: "ingreso" | "egreso"): Promise<ResultadoArca | { ok: false; error: string }> {
  try {
    await requerirPermiso(["planta.crear", "planta.editar"]);
    return await traerCartaPorte(ctg, uso === "ingreso" ? "ingreso" : "egreso");
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
