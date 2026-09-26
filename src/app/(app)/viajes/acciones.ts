"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso, obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto, anularGasto, sugerirTarifas, type EntradaViaje } from "@/lib/viajes/servicio";
import { parsearNumero } from "@/lib/validaciones";

export type EstadoAccion = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;

const CAMPOS: (keyof EntradaViaje)[] = [
  "fecha", "clienteId", "origenId", "destinoId", "productoId", "toneladas", "toneladasDestino", "tipoTransporte", "unidadId", "choferId", "transportistaId",
  "tarifaClienteModalidad", "tarifaClienteValor", "tarifaFleteroModalidad", "tarifaFleteroValor", "tarifaChoferModalidad", "tarifaChoferValor",
  "mercaderiaPropia", "campoId", "cosechaId", "observaciones", "viajeIdaId",
];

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

/** Tarifas sugeridas para completar el formulario (no guarda nada). */
export async function sugerirTarifasAccion(v: { fecha: string; clienteId: string; origenId: string; destinoId: string; productoId: string; choferId: string }) {
  await requerirPermiso(["viajes.crear", "viajes.editar"]);
  const n = (x: string) => (/^\d+$/.test(x) ? Number(x) : null);
  return sugerirTarifas({
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(v.fecha) ? new Date(`${v.fecha}T00:00:00Z`) : new Date(),
    clienteId: n(v.clienteId), origenId: n(v.origenId), destinoId: n(v.destinoId), productoId: n(v.productoId), choferId: n(v.choferId),
  });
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
  const tn = (campo: string) => {
    const t = String(f.get(campo) ?? "").trim();
    return t ? parsearNumero(t) : null;
  };
  const tnO = tn("toneladas");
  const tnD = tn("toneladasDestino");
  if (tnO === "NaN" || (tnO && (Number(tnO) <= 0 || Number(tnO) > 80))) return { errores: { toneladas: "Toneladas inválidas" } };
  if (tnD === "NaN" || (tnD && (Number(tnD) <= 0 || Number(tnD) > 80))) return { errores: { toneladasDestino: "Toneladas inválidas" } };
  try {
    await cambiarEstadoViaje(id, nuevo, u.id, { observacion: String(f.get("observacion") ?? "").trim() || null, toneladas: tnO, toneladasDestino: tnD });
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
  await marcarRetorno(id, estado, u.id);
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
