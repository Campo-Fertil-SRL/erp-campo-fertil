"use server";
// FB-465: emitir, anular y confirmar cartas de porte en ARCA desde el ERP.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularCartaPorte, revisarCartaPorte, confirmarArriboCtg, confirmarArriboIngreso, confirmarDefinitivaCtg, confirmarDefinitivaIngreso, emitirCartaPorte } from "@/lib/arca/emitirCpe";

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
// FB-467: también la pestaña «Cartas de porte» (con las fechas elegidas en «Confirmar recibidas»)
const volverSeguro = (v: string) => (/^\/planta\/(egresos\/)?\d+$/.test(v) || /^\/cartas-porte(\/recibidas(\?desde=\d{4}-\d{2}-\d{2}&hasta=\d{4}-\d{2}-\d{2})?)?$/.test(v) ? v : "/planta");
const ir = (url: string, r: { ok: boolean; error?: string }, ok: string) => redirect(`${url}${url.includes("?") ? "&" : "?"}${r.ok ? `aviso=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);

export type EstadoEmision = { error?: string } | undefined;
export type EstadoRevisionCpe = { error?: string; resumen?: string[] } | undefined;

/** FB-470: los mismos controles que al emitir, sin mandar nada a ARCA. */
export async function revisarCartaPorteAccion(_p: EstadoRevisionCpe, f: FormData): Promise<EstadoRevisionCpe> {
  await requerirPermiso("planta.editar");
  const r = await revisarCartaPorte(Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])));
  return r.ok ? { resumen: r.resumen } : { error: r.error };
}

export async function emitirCartaPorteAccion(_p: EstadoEmision, f: FormData): Promise<EstadoEmision> {
  const u = await requerirPermiso("planta.editar");
  const x = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]));
  const r = await emitirCartaPorte(x, u.id);
  if (!r.ok) return { error: r.error };
  revalidatePath("/planta"); revalidatePath("/cartas-porte");
  redirect(`${volverSeguro(g(f, "volver"))}?aviso=${encodeURIComponent(r.prueba ? `Carta de porte DE PRUEBA emitida en ARCA (sin validez): CTG ${r.ctg}` : `Carta de porte emitida en ARCA: CTG ${r.ctg}`)}`);
}

export async function anularCartaPorteAccion(id: number, volver: string, f: FormData) {
  const u = await requerirPermiso("planta.anular");
  const r = await anularCartaPorte(id, g(f, "motivo"), g(f, "observaciones"), u.id);
  revalidatePath("/planta");
  ir(volverSeguro(volver), r, "Carta de porte anulada en ARCA");
}

/** FB-467: confirmar por CTG desde «Cartas de porte → Confirmar recibidas». */
export async function confirmarArriboCtgAccion(ctg: string, volver: string) {
  const u = await requerirPermiso("planta.editar");
  const r = await confirmarArriboCtg(ctg, u.id);
  revalidatePath("/cartas-porte");
  ir(volverSeguro(volver), r, `Arribo confirmado en ARCA (CTG ${ctg})`);
}

export async function confirmarDefinitivaCtgAccion(ctg: string, volver: string, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await confirmarDefinitivaCtg(ctg, { pesoBruto: g(f, "pesoBruto"), pesoTara: g(f, "pesoTara"), cuitRecibidor: g(f, "cuitRecibidor") }, u.id);
  revalidatePath("/cartas-porte");
  ir(volverSeguro(volver), r, `Confirmación definitiva hecha en ARCA (CTG ${ctg})`);
}

export async function confirmarArriboAccion(ingresoId: number) {
  const u = await requerirPermiso("planta.editar");
  const r = await confirmarArriboIngreso(ingresoId, u.id);
  revalidatePath("/planta");
  ir(`/planta/${ingresoId}`, r, "Arribo confirmado en ARCA");
}

export async function confirmarDefinitivaAccion(ingresoId: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await confirmarDefinitivaIngreso(ingresoId, { pesoBruto: g(f, "pesoBruto"), pesoTara: g(f, "pesoTara"), cuitRecibidor: g(f, "cuitRecibidor") }, u.id);
  revalidatePath("/planta");
  ir(`/planta/${ingresoId}`, r, "Confirmación definitiva hecha en ARCA");
}
