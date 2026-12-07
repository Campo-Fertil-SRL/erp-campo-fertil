"use server";
// FB-314: acciones del acopio de combustible.
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { ajusteAcopio, anularMovimientoAcopio, borrarAcopio, cambiarTipoAcopio, crearAcopio, ingresoAcopio, salidaAcopio } from "@/lib/flota/acopio";

export type EstadoAcopio = { ok?: boolean; mensaje?: string; error?: string; valores?: Record<string, string> } | undefined;
const valoresDe = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).trim()])) as Record<string, string>;

async function conPermiso(p: string) {
  try { return await requerirPermiso(p); } catch (e) { return (e as Error).message; }
}

export async function crearAcopioAccion(_p: EstadoAcopio, f: FormData): Promise<EstadoAcopio> {
  const v = valoresDe(f), u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u, valores: v };
  const r = await crearAcopio(v, u.id);
  if (!r.ok) return { error: r.error, valores: v };
  revalidatePath("/flota/acopios");
  return { ok: true, mensaje: "Acopio creado." };
}

export async function movimientoAcopioAccion(_p: EstadoAcopio, f: FormData): Promise<EstadoAcopio> {
  const v = valoresDe(f), u = await conPermiso("combustible.crear");
  if (typeof u === "string") return { error: u, valores: v };
  const acopioId = Number(v.acopioId);
  const r = v.tipo === "INGRESO" ? await ingresoAcopio(acopioId, v, u.id) : v.tipo === "SALIDA" ? await salidaAcopio(acopioId, v, u.id) : v.tipo === "AJUSTE" ? await ajusteAcopio(acopioId, v, u.id) : { ok: false as const, error: "Movimiento inválido" };
  if (!r.ok) return { error: r.error, valores: v };
  revalidatePath(`/flota/acopios/${acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
  const aviso = "aviso" in r && r.aviso ? ` ${r.aviso}` : "";
  return { ok: true, mensaje: (v.tipo === "INGRESO" ? "Ingreso registrado." : v.tipo === "SALIDA" ? "Salida registrada." : "Ajuste registrado.") + aviso };
}

export async function anularMovimientoAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await anularMovimientoAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath(`/flota/acopios/${r.acopioId}`);
  revalidatePath("/flota/acopios");
  revalidatePath("/flota/combustible");
}

/** FB-339: borrar un acopio sin movimientos. */
export async function borrarAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.anular");
  const r = await borrarAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/flota/acopios");
}
/** FB-339: tanque ↔ cisterna. */
export async function cambiarTipoAcopioAccion(id: number) {
  const u = await requerirPermiso("combustible.crear");
  const r = await cambiarTipoAcopio(id, u.id);
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/flota/acopios");
}
