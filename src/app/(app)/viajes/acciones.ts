"use server";
import { mapaNombresClientes } from "@/lib/clientes/unificar";
import { redirect } from "next/navigation";
import { infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { revalidatePath } from "next/cache";
import { requerirPermiso, obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { distanciaEntre } from "@/lib/viajes/distancias";
import { guardarViaje, cambiarEstadoViaje, cambiarTarifasViaje, marcarRetorno, marcarIngresoPlanta, agregarGasto, anularGasto, sugerirTarifas, anularViajes, type EntradaViaje } from "@/lib/viajes/servicio";
import { parsearNumero } from "@/lib/validaciones";
import { auditar } from "@/lib/auditoria";

export type EstadoAccion = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;

const CAMPOS: (keyof EntradaViaje)[] = [
  "fecha", "clienteId", "origenId", "destinoId", "productoId", "toneladas", "toneladasDestino", "tipoTransporte", "unidadId", "choferId", "transportistaId",
  "tarifaClienteModalidad", "tarifaClienteValor", "tarifaFleteroModalidad", "tarifaFleteroValor", "tarifaChoferModalidad", "tarifaChoferValor",
  "cartaPorte", "fleteroDominio", "fleteroAcoplado", "fleteroChofer", "fleteroChoferCuil", "kmCargados", "kmReales", "tarifaLlena", "porcentajeTarifa", "aforo", "toneladasAforo", "movimientoInterno", "vaAPlanta", "tieneRetorno", "retornoOrigenId", "retornoDestinoId", "observaciones", "viajeIdaId",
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
  // Al guardar se vuelve al listado de viajes (FB-039)
  const v = await prisma.viaje.findUnique({ where: { id: r.id }, select: { numero: true, estado: true } });
  redirect(`/viajes?ok=${encodeURIComponent(`Viaje ${v ? numeroViaje(v.numero) : ""} ${id ? "actualizado" : "creado"}${v ? ` · ${infoEstado(v.estado).nombre}` : ""}.`)}`);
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

/** Km guardados del recorrido origen ↔ destino (FB-100), para proponerlos en el formulario (no guarda nada). */
export async function sugerirKmAccion(origenId: string, destinoId: string): Promise<number | null> {
  await requerirPermiso(["viajes.crear", "viajes.editar"]);
  const n = (x: string) => (/^\d+$/.test(x) ? Number(x) : 0);
  return distanciaEntre(n(origenId), n(destinoId));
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
  if (tnO === "NaN" || (tnO && (Number(tnO) <= 0 || Number(tnO) > 80 || /\.\d{5,}$/.test(tnO)))) return { errores: { toneladas: "Toneladas inválidas (hasta 4 decimales)" } };
  if (tnD === "NaN" || (tnD && (Number(tnD) <= 0 || Number(tnD) > 80 || /\.\d{5,}$/.test(tnD)))) return { errores: { toneladasDestino: "Toneladas inválidas (hasta 4 decimales)" } };
  try {
    await cambiarEstadoViaje(id, nuevo, u.id, { observacion: String(f.get("observacion") ?? "").trim() || null, toneladas: tnO, toneladasDestino: tnD });
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  revalidatePath(`/viajes/${id}`);
  revalidatePath("/chofer");
  return { mensaje: undefined, errores: undefined, valores: { ok: "1" } };
}

/** FB-167: marcar / quitar «Ingreso en planta» desde la ficha del viaje (aunque esté finalizado). */
export async function ingresoPlantaAccion(id: number, f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  const error = await marcarIngresoPlanta(id, f.get("marcar") === "1", u.id);
  revalidatePath(`/viajes/${id}`);
  redirect(error ? `/viajes/${id}?ok=${encodeURIComponent(`Error: ${error}`)}` : `/viajes/${id}`);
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

/**
 * Alta rápida desde el viaje de un cliente, producto u origen/destino que no existe.
 * Queda marcado "revisar" para que el responsable complete la ficha en su maestro.
 */
export async function crearRapidoAccion(tipo: "cliente" | "producto" | "lugar" | "fletero", nombre: string): Promise<{ ok: true; opcion: { valor: string; etiqueta: string } } | { ok: false; error: string }> {
  let u;
  try {
    u = await requerirPermiso(["viajes.crear", "viajes.editar"]);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const n = nombre.trim().replace(/\s+/g, " ").slice(0, 150);
  if (n.length < 2) return { ok: false, error: "Escribí al menos 2 letras" };
  const igual = { equals: n, mode: "insensitive" as const };
  const alta = async (modulo: string, id: number) =>
    auditar({ usuarioId: u.id, operacion: "CREAR", modulo, registroId: id, despues: { nombre: n, origen: "alta rápida desde un viaje (ficha a completar)" } });
  try {
    if (tipo === "cliente") {
      let c = await prisma.cliente.findFirst({ where: { razonSocial: igual } });
      // FB-159: un nombre de cliente unificado lleva al que quedó
      if (c?.unificadoEnId) { const u = (await mapaNombresClientes()).buscar(c.razonSocial); c = u ? await prisma.cliente.findUnique({ where: { id: u.id } }) : c; }
      if (!c) { c = await prisma.cliente.create({ data: { razonSocial: n, revisar: true } }); await alta("clientes", c.id); }
      return { ok: true, opcion: { valor: String(c.id), etiqueta: c.razonSocial } };
    }
    // Fletero (FB-122): proveedor con rubro «Fletero»; su ficha (CUIT, condición fiscal) se completa en Proveedores
    if (tipo === "fletero") {
      let f = await prisma.proveedor.findFirst({ where: { razonSocial: igual } });
      if (!f) { f = await prisma.proveedor.create({ data: { razonSocial: n, rubro: "Fletero", esFletero: true, observaciones: "Alta rápida desde un viaje: completar CUIT y condición fiscal" } }); await alta("fleteros", f.id); }
      else if (!f.activo) return { ok: false, error: `${f.razonSocial} existe pero está dado de baja` };
      else if (!f.esFletero) await prisma.proveedor.update({ where: { id: f.id }, data: { esFletero: true } }); // FB-204: pasa a Fleteros
      return { ok: true, opcion: { valor: String(f.id), etiqueta: f.razonSocial } };
    }
    if (tipo === "producto") {
      let p = await prisma.productoCarga.findFirst({ where: { nombre: igual } });
      if (!p) { p = await prisma.productoCarga.create({ data: { nombre: n, revisar: true } }); await alta("productos-carga", p.id); }
      return { ok: true, opcion: { valor: String(p.id), etiqueta: p.nombre } };
    }
    // FB-207: si es el nombre de un lugar unificado, se toma el que quedó
    const ali = await prisma.lugar.findFirst({ where: { nombre: igual, unificadoEnId: { not: null } }, select: { unificadoEnId: true } });
    let l = ali?.unificadoEnId ? await prisma.lugar.findUnique({ where: { id: ali.unificadoEnId } }) : await prisma.lugar.findFirst({ where: { nombre: igual } });
    if (!l) { l = await prisma.lugar.create({ data: { nombre: n, revisar: true } }); await alta("lugares", l.id); }
    return { ok: true, opcion: { valor: String(l.id), etiqueta: l.nombre } };
  } catch (e) {
    return { ok: false, error: `No se pudo crear: ${(e as Error).message}` };
  }
}

export type EstadoTarifas = { ok?: boolean; errores?: Record<string, string>; mensaje?: string } | undefined;

/** Cambio de tarifas de un viaje, también finalizado (FB-077): cliente hasta la factura, chofer hasta la liquidación. */
export async function cambiarTarifasAccion(id: number, _p: EstadoTarifas, f: FormData): Promise<EstadoTarifas> {
  const u = await requerirPermiso("viajes.editar");
  const g = (k: string) => String(f.get(k) ?? "");
  const r = await cambiarTarifasViaje(id, {
    tarifaClienteModalidad: g("tarifaClienteModalidad"), tarifaClienteValor: g("tarifaClienteValor"),
    tarifaFleteroModalidad: g("tarifaFleteroModalidad"), tarifaFleteroValor: g("tarifaFleteroValor"),
    tarifaChoferModalidad: g("tarifaChoferModalidad"), tarifaChoferValor: g("tarifaChoferValor"),
  }, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los datos marcados" };
  revalidatePath(`/viajes/${id}`);
  revalidatePath("/viajes");
  return { ok: true, mensaje: "Tarifas actualizadas e importes recalculados." };
}


/** Anula uno o varios viajes (FB-121): desde la ficha del viaje o desde la lista con los tildados. */
export async function anularViajesAccion(f: FormData) {
  const u = await requerirPermiso("viajes.anular");
  const ids = f.getAll("viaje").map(Number);
  const volver = String(f.get("volver") ?? "");
  const destino = volver.startsWith("/viajes") ? volver.replace(/[?&]ok=[^&]*/, "") : "/viajes";
  let msg: string;
  try {
    const n = await anularViajes(ids, String(f.get("motivo") ?? ""), u.id);
    msg = n === 1 ? "Viaje anulado." : `${n} viajes anulados.`;
  } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/viajes");
  redirect(`${destino}${destino.includes("?") ? "&" : "?"}ok=${encodeURIComponent(msg)}`);
}
