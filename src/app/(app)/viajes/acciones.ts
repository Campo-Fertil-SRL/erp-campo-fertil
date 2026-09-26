"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso, obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto, anularGasto, buscarTarifa, type EntradaViaje } from "@/lib/viajes/servicio";
import { calcularImporte } from "@/lib/viajes/calculos";
import { parsearNumero } from "@/lib/validaciones";

export type EstadoAccion = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;

const CAMPOS: (keyof EntradaViaje)[] = ["fecha", "clienteId", "origenId", "destinoId", "productoId", "toneladas", "camionId", "acopladoId", "choferId", "kmEstimados", "kmReales", "kmCargados", "kmVacios", "importeManual", "observaciones", "viajeIdaId", "cosechaId", "tipoTransporte", "transportistaId"];

export async function guardarViajeAccion(id: number | null, _p: EstadoAccion, f: FormData): Promise<EstadoAccion> {
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, String(f.get(c) ?? "")])) as Record<string, string>;
  let u;
  try {
    u = await requerirPermiso(id ? "viajes.editar" : "viajes.crear");
  } catch (e) {
    return { mensaje: (e as Error).message, valores };
  }
  const r = await guardarViaje(valores as unknown as EntradaViaje, id, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
  revalidatePath("/viajes");
  redirect(`/viajes/${r.id}?ok=${id ? "editado" : "creado"}`);
}

/** Cotización en vivo para el formulario (no guarda nada). */
export async function cotizarViaje(v: { fecha: string; clienteId: string; origenId: string; destinoId: string; productoId: string; toneladas: string; kmCargados: string; kmEstimados: string }) {
  await requerirPermiso(["viajes.crear", "viajes.editar"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.fecha) || !v.clienteId || !v.origenId || !v.destinoId) return null;
  const t = await buscarTarifa(prisma, {
    fecha: new Date(`${v.fecha}T00:00:00Z`), clienteId: Number(v.clienteId), origenId: Number(v.origenId), destinoId: Number(v.destinoId), productoId: v.productoId ? Number(v.productoId) : null,
  });
  if (!t) return { tarifa: null };
  const n = (x: string) => { const p = parsearNumero(x); return p && p !== "NaN" ? p : null; };
  const importe = calcularImporte(t.modalidad, t.valor.toString(), { toneladas: n(v.toneladas), kmCargados: n(v.kmCargados) ? Number(n(v.kmCargados)) : null, kmEstimados: n(v.kmEstimados) ? Number(n(v.kmEstimados)) : null });
  return { tarifa: { nombre: t.nombre, modalidad: t.modalidad, valor: t.valor.toString() }, importe: importe.toString() };
}

/** Cambio de estado: lo pueden hacer quienes editan viajes, o el chofer asignado desde su app. */
export async function cambiarEstadoAccion(id: number, _p: EstadoAccion, f: FormData): Promise<EstadoAccion> {
  const u = await obtenerUsuario();
  if (!u) return { mensaje: "Sesión vencida" };
  const puedeGeneral = tienePermiso(u, "viajes.editar");
  if (!puedeGeneral) {
    const esSuyo = tienePermiso(u, "chofer_app.editar") && (await prisma.viaje.count({ where: { id, chofer: { usuarioId: u.id } } })) > 0;
    if (!esSuyo) return { mensaje: "No tenés permiso para cambiar el estado de este viaje" };
  }
  const nuevo = String(f.get("estado") ?? "");
  if (nuevo === "CANCELADO" && !tienePermiso(u, "viajes.anular")) return { mensaje: "No tenés permiso para cancelar viajes" };
  const km = String(f.get("kmReales") ?? "").trim();
  const tn = String(f.get("toneladas") ?? "").trim();
  const kmN = km ? parsearNumero(km) : null;
  const tnN = tn ? parsearNumero(tn) : null;
  if (kmN === "NaN" || (kmN && !/^\d+$/.test(kmN))) return { errores: { kmReales: "Km inválidos" } };
  if (tnN === "NaN" || (tnN && (Number(tnN) <= 0 || Number(tnN) > 80))) return { errores: { toneladas: "Toneladas inválidas" } };
  try {
    await cambiarEstadoViaje(id, nuevo, u.id, { observacion: String(f.get("observacion") ?? "").trim() || null, kmReales: kmN ? Number(kmN) : null, toneladas: tnN });
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  revalidatePath(`/viajes/${id}`);
  revalidatePath("/chofer");
  return { mensaje: undefined, errores: undefined, valores: { ok: "1" } };
}

export async function marcarRetornoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  const estado = String(f.get("retorno")) as "VACIO" | "SIN_RETORNO" | "PENDIENTE";
  const km = parsearNumero(String(f.get("kmVacios") ?? ""));
  await marcarRetorno(id, estado, km && km !== "NaN" ? Math.round(Number(km)) : null, u.id);
  revalidatePath(`/viajes/${id}`);
  redirect(`/viajes/${id}?ok=retorno`);
}

export async function agregarGastoAccion(id: number, _p: EstadoAccion, f: FormData): Promise<EstadoAccion> {
  const u = await obtenerUsuario();
  if (!u) return { mensaje: "Sesión vencida" };
  const esChoferDelViaje = tienePermiso(u, "chofer_app.editar") && (await prisma.viaje.count({ where: { id, chofer: { usuarioId: u.id } } })) > 0;
  if (!tienePermiso(u, "viajes.editar") && !esChoferDelViaje) return { mensaje: "Sin permiso" };
  const g = { tipo: String(f.get("tipo") ?? ""), descripcion: String(f.get("descripcion") ?? ""), importe: String(f.get("importe") ?? ""), fecha: String(f.get("fecha") ?? "") };
  const e = await agregarGasto(id, g, u.id);
  if (e) return { errores: e, mensaje: e._, valores: g };
  revalidatePath(`/viajes/${id}`);
  revalidatePath("/chofer");
  return { valores: { ok: "1" } };
}

export async function anularGastoAccion(viajeId: number, gastoId: number) {
  const u = await requerirPermiso("viajes.anular");
  await anularGasto(gastoId, u.id);
  revalidatePath(`/viajes/${viajeId}`);
}
