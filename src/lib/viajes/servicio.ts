// Servicio de viajes: alta/edición con las tarifas del propio viaje (cliente, fletero y chofer),
// estados con historial y sincronización automática del estado de camión y acoplado, retornos y gastos.
import { Decimal } from "decimal.js";
import { aprenderDistancia } from "./distancias";
import { prisma, type Tx } from "../db";
import { auditar, diferencias } from "../auditoria";
import { cuitValido, normalizarPatente, parsearNumero, patenteValida } from "../validaciones";
import { CLIENTE_A_COMPLETAR } from "./ordenCargaTipos";
import { sincronizarEstadoEquipo } from "../flota/estados";
import {
  ESTADOS_ACTIVOS, ESTADOS_CERRADOS, calcularImporte, estadoEquipoDeViaje, comisionViaje, aforoDe, infoEstado, numeroViaje, puedeTransicionar, toneladasLiquidables, type EstadoViaje, esCtg, claveCartaPorte,
} from "./calculos";

export type Errores = Record<string, string>;
export type Resultado = { ok: true; id: number } | { ok: false; errores: Errores };

export interface EntradaViaje {
  fecha: string;
  clienteId: string;
  origenId: string;
  destinoId: string;
  productoId?: string;
  toneladas?: string; // origen
  toneladasDestino?: string;
  tipoTransporte?: string; // PROPIO | CONTRATADO
  unidadId?: string;
  choferId?: string;
  transportistaId?: string;
  fleteroDominio?: string; // FB-303: dominio del camión del fletero (a mano)
  fleteroAcoplado?: string;
  fleteroChofer?: string;
  fleteroChoferCuil?: string; // FB-313
  tarifaClienteModalidad?: string;
  tarifaClienteValor?: string;
  tarifaFleteroModalidad?: string;
  tarifaFleteroValor?: string;
  tarifaChoferModalidad?: string;
  tarifaChoferValor?: string;
  cartaPorte?: string; // N° de CTG o de remito
  kmCargados?: string; // FB-100/109: km CTG/RTO (los de la carta de porte; se proponen los del recorrido)
  kmReales?: string; // FB-109: km reales recorridos
  tarifaLlena?: string; // FB-130: "SI" (el chofer/fletero cobra la tarifa del cliente) | "NO" (un %) | "" (tarifa aparte)
  porcentajeTarifa?: string; // FB-130: % de la tarifa del cliente que se le paga, si no es llena
  aforo?: string; // FB-131: "1" si se afora
  toneladasAforo?: string; // FB-144: toneladas a las que se afora (las tarifas por tonelada se calculan sobre ellas)
  movimientoInterno?: string; // FB-132: "1" si es movimiento interno (RTO del talonario interno)
  vaAPlanta?: string; // FB-167: "1" si el viaje descarga en nuestra planta (ingreso en planta)
  tieneRetorno?: string; // "SI" | "NO" (FB-036: se pregunta al guardar; sin el campo, se decide por la zona del destino)
  retornoOrigenId?: string;
  retornoDestinoId?: string;
  observaciones?: string;
  viajeIdaId?: string;
}

type Datos = {
  fecha: Date;
  clienteId: number;
  origenId: number;
  destinoId: number;
  productoId: number | null;
  toneladas: string | null;
  toneladasDestino: string | null;
  tipoTransporte: string;
  unidadId: number | null;
  choferId: number | null;
  transportistaId: number | null;
  fleteroDominio: string | null;
  fleteroAcoplado: string | null;
  fleteroChofer: string | null;
  fleteroChoferCuil: string | null;
  tarifaClienteModalidad: string | null;
  tarifaClienteValor: string | null;
  tarifaFleteroModalidad: string | null;
  tarifaFleteroValor: string | null;
  tarifaChoferModalidad: string | null;
  tarifaChoferValor: string | null;
  cartaPorte: string | null;
  kmCargados: number | null;
  kmReales: number | null;
  tarifaLlena: boolean | null;
  porcentajeTarifa: string | null;
  aforo: boolean;
  toneladasAforo: string | null;
  movimientoInterno: boolean;
  vaAPlanta: boolean;
  tieneRetorno: "SI" | "NO" | null;
  retornoOrigenId: number | null;
  retornoDestinoId: number | null;
  observaciones: string | null;
  viajeIdaId: number | null;
};

function entero(v: string | undefined, campo: string, e: Errores, req = false): number | null {
  const t = (v ?? "").trim();
  if (!t) {
    if (req) e[campo] = "Campo obligatorio";
    return null;
  }
  const n = parsearNumero(t);
  if (n === null || n === "NaN" || !/^\d+$/.test(n)) {
    e[campo] = "Debe ser un número entero positivo";
    return null;
  }
  return Number(n);
}

function decimal(v: string | undefined, campo: string, e: Errores): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const n = parsearNumero(t);
  if (n === null || n === "NaN" || Number(n) < 0) {
    e[campo] = "Número inválido";
    return null;
  }
  return n;
}

const unaDe = (v: string | undefined, validas: string[], porDefecto: string) => (v && validas.includes(v) ? v : porDefecto);

export function parsearViaje(x: EntradaViaje): { datos: Datos; errores: Errores } {
  const e: Errores = {};
  let fecha = new Date(NaN);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "")) e.fecha = "Fecha obligatoria";
  else fecha = new Date(`${x.fecha}T00:00:00.000Z`);
  const datos: Datos = {
    fecha,
    clienteId: entero(x.clienteId, "clienteId", e, true) ?? 0,
    origenId: entero(x.origenId, "origenId", e, true) ?? 0,
    destinoId: entero(x.destinoId, "destinoId", e, true) ?? 0,
    productoId: entero(x.productoId, "productoId", e),
    toneladas: decimal(x.toneladas, "toneladas", e),
    toneladasDestino: decimal(x.toneladasDestino, "toneladasDestino", e),
    tipoTransporte: x.tipoTransporte === "CONTRATADO" ? "CONTRATADO" : "PROPIO",
    unidadId: entero(x.unidadId, "unidadId", e),
    choferId: entero(x.choferId, "choferId", e),
    transportistaId: entero(x.transportistaId, "transportistaId", e),
    fleteroDominio: normalizarPatente(x.fleteroDominio ?? "").slice(0, 12) || null,
    fleteroAcoplado: normalizarPatente(x.fleteroAcoplado ?? "").slice(0, 12) || null,
    fleteroChofer: (x.fleteroChofer ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || null,
    fleteroChoferCuil: (x.fleteroChoferCuil ?? "").replace(/\D/g, "").slice(0, 11) || null,
    tarifaClienteModalidad: unaDe(x.tarifaClienteModalidad, ["POR_TONELADA", "POR_VIAJE"], "POR_TONELADA"),
    tarifaClienteValor: decimal(x.tarifaClienteValor, "tarifaClienteValor", e),
    tarifaFleteroModalidad: unaDe(x.tarifaFleteroModalidad, ["POR_TONELADA", "POR_VIAJE"], "POR_TONELADA"),
    tarifaFleteroValor: decimal(x.tarifaFleteroValor, "tarifaFleteroValor", e),
    // Monto del chofer (FB-033): $ por tonelada o $ por viaje (acepta los códigos viejos TONELADA / VIAJE)
    tarifaChoferModalidad: unaDe({ TONELADA: "POR_TONELADA", VIAJE: "POR_VIAJE" }[x.tarifaChoferModalidad ?? ""] ?? x.tarifaChoferModalidad, ["POR_TONELADA", "POR_VIAJE"], "POR_TONELADA"),
    tarifaChoferValor: decimal(x.tarifaChoferValor, "tarifaChoferValor", e),
    cartaPorte: (() => { const t = (x.cartaPorte ?? "").trim().replace(/\s+/g, " ").slice(0, 40); return t ? (esCtg(t) ? t.replace(/\D/g, "") : t) : null; })(), // FB-312: la CTG, solo dígitos
    kmCargados: entero(x.kmCargados, "kmCargados", e),
    kmReales: entero(x.kmReales, "kmReales", e),
    tarifaLlena: x.tarifaLlena === "SI" ? true : x.tarifaLlena === "NO" ? false : null,
    porcentajeTarifa: decimal(x.porcentajeTarifa, "porcentajeTarifa", e),
    aforo: x.aforo === "1" || x.aforo === "on" || x.aforo === "true",
    toneladasAforo: decimal(x.toneladasAforo, "toneladasAforo", e),
    movimientoInterno: x.movimientoInterno === "1" || x.movimientoInterno === "on" || x.movimientoInterno === "true",
    vaAPlanta: x.vaAPlanta === "1" || x.vaAPlanta === "on" || x.vaAPlanta === "true",
    tieneRetorno: x.tieneRetorno === "SI" || x.tieneRetorno === "NO" ? x.tieneRetorno : null,
    retornoOrigenId: entero(x.retornoOrigenId, "retornoOrigenId", e),
    retornoDestinoId: entero(x.retornoDestinoId, "retornoDestinoId", e),
    observaciones: (x.observaciones ?? "").trim().slice(0, 2000) || null,
    viajeIdaId: entero(x.viajeIdaId, "viajeIdaId", e),
  };
  if (datos.tipoTransporte === "CONTRATADO") {
    if (!datos.transportistaId) e.transportistaId = "Elegí el fletero (transportista)";
    if (datos.fleteroDominio && !patenteValida(datos.fleteroDominio)) e.fleteroDominio = "Dominio inválido";
    if (datos.fleteroAcoplado && !patenteValida(datos.fleteroAcoplado)) e.fleteroAcoplado = "Dominio del acoplado inválido";
    if (datos.fleteroChoferCuil && !cuitValido(datos.fleteroChoferCuil)) e.fleteroChoferCuil = "CUIL inválido";
    datos.unidadId = null;
    datos.choferId = null;
    datos.tarifaChoferValor = null;
  } else {
    datos.transportistaId = null;
    datos.tarifaFleteroValor = null;
    datos.fleteroDominio = datos.fleteroAcoplado = datos.fleteroChofer = datos.fleteroChoferCuil = null;
  }
  // FB-130: con «tarifa llena» el chofer (o el fletero) cobra la tarifa del cliente; si no, el % indicado de ella
  if (datos.tarifaLlena !== null) {
    const pct = datos.tarifaLlena ? new Decimal(100) : datos.porcentajeTarifa ? new Decimal(datos.porcentajeTarifa) : null;
    if (!datos.tarifaLlena && (!pct || !pct.gt(0) || pct.gt(100))) e.porcentajeTarifa = "Indicá el % que se paga (más de 0 y hasta 100)";
    const valor = datos.tarifaClienteValor && pct && pct.gt(0) ? new Decimal(datos.tarifaClienteValor).mul(pct).div(100).toDecimalPlaces(2).toString() : null;
    if (datos.tipoTransporte === "CONTRATADO") { datos.tarifaFleteroModalidad = datos.tarifaClienteModalidad; datos.tarifaFleteroValor = valor; }
    else { datos.tarifaChoferModalidad = datos.tarifaClienteModalidad; datos.tarifaChoferValor = valor; }
    if (datos.tarifaLlena) datos.porcentajeTarifa = null;
  } else datos.porcentajeTarifa = null;
  if (!datos.tarifaClienteValor) datos.tarifaClienteModalidad = null;
  if (!datos.tarifaFleteroValor) datos.tarifaFleteroModalidad = null;
  if (!datos.tarifaChoferValor) datos.tarifaChoferModalidad = null;
  // Retorno previsto (FB-036): el formulario siempre pregunta; un viaje de retorno no lleva otro retorno
  if (datos.viajeIdaId) { datos.tieneRetorno = null; datos.retornoOrigenId = null; datos.retornoDestinoId = null; }
  else if (x.tieneRetorno !== undefined && !datos.tieneRetorno) e.tieneRetorno = "Indicá si el viaje tiene retorno";
  if (datos.tieneRetorno === "SI") {
    if (!datos.retornoOrigenId) datos.retornoOrigenId = datos.destinoId || null;
    if (!datos.retornoDestinoId) e.retornoDestinoId = "Indicá el destino del retorno";
  } else { datos.retornoOrigenId = null; datos.retornoDestinoId = null; }
  if (datos.origenId && datos.origenId === datos.destinoId) e.destinoId = "El destino debe ser distinto del origen";
  for (const k of ["toneladas", "toneladasDestino"] as const) if (datos[k] && /\.\d{5,}$/.test(datos[k]!)) e[k] = "Hasta 4 decimales";
  for (const k of ["kmCargados", "kmReales"] as const) if (datos[k] !== null && datos[k]! > 5000) e[k] = "Revisá los km (máximo 5.000)";
  if (datos.toneladas && Number(datos.toneladas) > 80) e.toneladas = "Revisá las toneladas (máximo 80 t)";
  if (!datos.aforo) datos.toneladasAforo = null;
  else if (datos.toneladasAforo && (Number(datos.toneladasAforo) <= 0 || Number(datos.toneladasAforo) > 80)) e.toneladasAforo = "Entre 0 y 80 t";
  else if (datos.toneladasAforo && /\.\d{5,}$/.test(datos.toneladasAforo)) e.toneladasAforo = "Hasta 4 decimales";
  if (datos.toneladasDestino && Number(datos.toneladasDestino) > 80) e.toneladasDestino = "Revisá las toneladas (máximo 80 t)";
  return { datos, errores: e };
}

async function validarReferencias(tx: Tx, d: Datos, viajeId: number | null, e: Errores) {
  // Dentro de una transacción las consultas van en secuencia (una conexión no admite consultas en paralelo).
  const cliente = await tx.cliente.findFirst({ where: { id: d.clienteId, activo: true } });
  const origen = await tx.lugar.findFirst({ where: { id: d.origenId, activo: true } });
  const destino = await tx.lugar.findFirst({ where: { id: d.destinoId, activo: true }, include: { zona: true } });
  if (d.clienteId && !cliente) e.clienteId = "Cliente inválido o inactivo";
  if (d.origenId && !origen) e.origenId = "Origen inválido o inactivo";
  if (d.destinoId && !destino) e.destinoId = "Destino inválido o inactivo";
  if (d.productoId && !(await tx.productoCarga.findFirst({ where: { id: d.productoId, activo: true } }))) e.productoId = "Producto inválido";
  if (d.retornoOrigenId && !(await tx.lugar.findFirst({ where: { id: d.retornoOrigenId } }))) e.retornoOrigenId = "Origen del retorno inválido";
  if (d.retornoDestinoId && !(await tx.lugar.findFirst({ where: { id: d.retornoDestinoId } }))) e.retornoDestinoId = "Destino del retorno inválido";
  const unidad = d.unidadId ? await tx.unidad.findFirst({ where: { id: d.unidadId }, include: { camion: true, acoplado: true } }) : null;
  if (d.unidadId && (!unidad || (!unidad.activo && !viajeId))) e.unidadId = "Equipo inválido o inactivo";
  const chofer = d.choferId ? await tx.chofer.findFirst({ where: { id: d.choferId, activo: true } }) : null;
  if (d.choferId && !chofer) e.choferId = "Chofer inválido o inactivo";
  else if (chofer && chofer.estado !== "ACTIVO") e.choferId = "El chofer no está en estado Activo";

  // Un equipo, camión, acoplado o chofer no puede estar en dos viajes en curso a la vez, salvo la ida y su
  // retorno (FB-039): el retorno se carga con el mismo equipo aunque la ida todavía no tenga la descarga.
  // FB-205: tampoco bloquea un viaje anterior que ya cargó (tiene toneladas de origen) y solo espera la descarga,
  // que puede demorar; sigue «En viaje» hasta que se informe y el equipo no queda Disponible mientras tenga otro.
  const excluir = [...(viajeId ? [{ id: viajeId }, { viajeIdaId: viajeId }] : []), ...(d.viajeIdaId ? [{ id: d.viajeIdaId }] : [])];
  const ocupado = async (campo: "unidadId" | "camionId" | "acopladoId" | "choferId", id: number | null | undefined, clave: string) => {
    if (!id || e[clave]) return;
    const otro = await tx.viaje.findFirst({ where: {
      [campo]: id, OR: [{ estado: { in: ESTADOS_ACTIVOS } }, { estado: "PENDIENTE", viajeIdaId: { not: null } }],
      AND: [{ OR: [{ toneladas: null }, { toneladas: { lte: 0 } }] }, ...(excluir.length ? [{ NOT: excluir }] : [])],
    } });
    if (otro) e[clave] = `${campo === "choferId" ? "El chofer" : campo === "unidadId" ? "El equipo" : campo === "camionId" ? `El camión ${unidad?.camion.patente ?? unidad?.camion.interno ?? ""}` : `El acoplado ${unidad?.acoplado?.patente ?? unidad?.acoplado?.interno ?? ""}`} ya está en el viaje ${numeroViaje(otro.numero)} en curso`;
  };
  await ocupado("unidadId", d.unidadId, "unidadId");
  await ocupado("camionId", unidad?.camionId, "unidadId");
  await ocupado("acopladoId", unidad?.acopladoId, "unidadId");
  await ocupado("choferId", d.choferId, "choferId");

  if (d.transportistaId && !(await tx.proveedor.findFirst({ where: { id: d.transportistaId, activo: true } }))) e.transportistaId = "Fletero inválido";
  if (d.viajeIdaId) {
    const ida = await tx.viaje.findUnique({ where: { id: d.viajeIdaId }, include: { viajeRetorno: true } });
    if (!ida) e.viajeIdaId = "Viaje de ida inexistente";
    else if (ida.viajeRetorno && ida.viajeRetorno.id !== viajeId) e.viajeIdaId = `El viaje ${numeroViaje(ida.numero)} ya tiene retorno`;
    else if (ida.viajeIdaId) e.viajeIdaId = "Un viaje de retorno no puede tener a su vez retorno";
    else if (ida.id === viajeId) e.viajeIdaId = "Un viaje no puede ser su propio retorno";
  }
  return { destino, chofer, unidad };
}

/** Importes del viaje a partir de sus tarifas y toneladas (destino, o origen si aún no se descargó). */
export function importesViaje(t: {
  toneladas: string | null; toneladasDestino: string | null; toneladasAforo?: string | null;
  clienteModalidad: string | null; clienteValor: string | null;
  fleteroModalidad: string | null; fleteroValor: string | null;
  choferModalidad: string | null; choferValor: string | null;
}) {
  const tn = toneladasLiquidables(t.toneladas, t.toneladasDestino, t.toneladasAforo);
  const importe = calcularImporte(t.clienteModalidad, t.clienteValor, { toneladas: tn });
  const fletero = calcularImporte(t.fleteroModalidad, t.fleteroValor, { toneladas: tn });
  const comision = comisionViaje(t.choferModalidad, t.choferValor, { importe, toneladas: tn });
  return { importe, fletero, comision };
}

/**
 * Tarifas sugeridas para un viaje nuevo: las del último viaje con el mismo cliente, origen y destino;
 * la del chofer, la de su último viaje (o su regla de comisión / % de la ficha).
 */
export async function sugerirTarifas(c: { clienteId: number | null; origenId: number | null; destinoId: number | null; productoId: number | null; choferId: number | null; fecha: Date }) {
  const r: { cliente?: { modalidad: string; valor: string }; fletero?: { modalidad: string; valor: string }; chofer?: { modalidad: string; valor: string } } = {};
  if (c.clienteId && c.origenId && c.destinoId) {
    const base = { clienteId: c.clienteId, origenId: c.origenId, destinoId: c.destinoId, estado: { not: "CANCELADO" } };
    const vc = await prisma.viaje.findFirst({ where: { ...base, tarifaValor: { not: null } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
    if (vc?.tarifaModalidad && vc.tarifaValor && vc.tarifaModalidad !== "POR_KM") r.cliente = { modalidad: vc.tarifaModalidad, valor: vc.tarifaValor.toString() };
    const vf = await prisma.viaje.findFirst({ where: { ...base, fleteroValor: { not: null } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
    if (vf?.fleteroModalidad && vf.fleteroValor) r.fletero = { modalidad: vf.fleteroModalidad, valor: vf.fleteroValor.toString() };
  }
  if (c.choferId) {
    const chofer = await prisma.chofer.findUnique({ where: { id: c.choferId } });
    if (chofer?.modalidadLiquidacion === "SUELDO_FIJO") return r;
    // Tarifa del chofer (monto, FB-033): la de su último viaje en el mismo recorrido; si no hay, igual a la del cliente
    const vch = await prisma.viaje.findFirst({ where: { choferId: c.choferId, tarifaChoferValor: { not: null }, estado: { not: "CANCELADO" }, ...(c.origenId && c.destinoId ? { origenId: c.origenId, destinoId: c.destinoId } : {}) }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
    if (vch?.tarifaChoferModalidad && vch.tarifaChoferValor) r.chofer = { modalidad: vch.tarifaChoferModalidad, valor: vch.tarifaChoferValor.toString() };
    else if (r.cliente) r.chofer = { ...r.cliente };
  }
  return r;
}

export const PORCENTAJE_TARIFA = "PORCENTAJE_TARIFA"; // comisión = % de la ficha sobre el monto del chofer

/** % de comisión de la ficha del chofer (null: sueldo fijo o sin % cargado). */
export async function porcentajeChofer(db: Tx | typeof prisma, choferId: number): Promise<Decimal | null> {
  const ch = await db.chofer.findUnique({ where: { id: choferId } });
  if (!ch || ch.modalidadLiquidacion === "SUELDO_FIJO" || !ch.porcentajeComision || Number(ch.porcentajeComision) <= 0) return null;
  return new Decimal(ch.porcentajeComision.toString());
}

/** Comisión sobre el monto del chofer con un % (0 si no hay %). */
export const comisionSobreTarifa = (importeChofer: Decimal.Value | { toString(): string }, pct: Decimal.Value | { toString(): string } | null) =>
  pct == null ? new Decimal(0) : new Decimal(importeChofer.toString()).mul(pct.toString()).div(100).toDecimalPlaces(2);

/**
 * (Viajes anteriores a FB-033) Comisión que corresponde HOY al chofer: el % de comisión de su ficha, sobre la facturación neta (sin IVA).
 * Sueldo fijo = sin comisión ({ modalidad: null }). null si no tiene % cargado (se conserva lo del viaje).
 * Las reglas de comisión de choferes ya no se usan (FB-029): quedan guardadas pero no se aplican.
 */
export async function comisionVigente(db: Tx | typeof prisma, c: { choferId: number }): Promise<{ modalidad: string; valor: string } | { modalidad: null; valor: null } | null> {
  const chofer = await db.chofer.findUnique({ where: { id: c.choferId } });
  if (!chofer) return null;
  if (chofer.modalidadLiquidacion === "SUELDO_FIJO") return { modalidad: null, valor: null };
  if (chofer.porcentajeComision && Number(chofer.porcentajeComision) > 0) return { modalidad: "FACTURACION", valor: chofer.porcentajeComision.toString() };
  return null;
}

/** FB-312: otro viaje (no anulado) con la misma CTG (cualquier cliente) o el mismo remito del mismo cliente. */
export async function cartaPorteRepetida(db: Tx | typeof prisma, cartaPorte: string, clienteId: number, excluirId: number | null) {
  const clave = claveCartaPorte(cartaPorte);
  const filas = esCtg(cartaPorte)
    ? await db.$queryRaw<{ numero: number; cliente: string }[]>`SELECT v.numero, c.razon_social AS cliente FROM viajes v JOIN clientes c ON c.id = v.cliente_id WHERE v.estado <> 'CANCELADO' AND v.id <> ${excluirId ?? 0} AND regexp_replace(coalesce(v.carta_porte, ''), '[^0-9]', '', 'g') = ${clave} LIMIT 1`
    : await db.$queryRaw<{ numero: number; cliente: string }[]>`SELECT v.numero, c.razon_social AS cliente FROM viajes v JOIN clientes c ON c.id = v.cliente_id WHERE v.estado <> 'CANCELADO' AND v.id <> ${excluirId ?? 0} AND v.cliente_id = ${clienteId} AND upper(regexp_replace(trim(coalesce(v.carta_porte, '')), '[[:space:]]+', ' ', 'g')) = ${clave} LIMIT 1`;
  return filas[0] ?? null;
}

/** FB-312: CTG o remitos que ya estaban repetidos (de antes del control), para corregirlos. */
export async function cartasPorteRepetidas() {
  return prisma.$queryRaw<{ clave: string; tipo: string; viajes: string; cantidad: number }[]>`
    SELECT clave, tipo, string_agg('V-' || lpad(numero::text, 5, '0'), ', ' ORDER BY numero) AS viajes, count(*)::int AS cantidad FROM (
      SELECT v.numero, CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN 'CTG' ELSE 'Remito' END AS tipo,
        CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g')
          ELSE upper(regexp_replace(trim(v.carta_porte), '[[:space:]]+', ' ', 'g')) || ' · ' || c.razon_social END AS clave
      FROM viajes v JOIN clientes c ON c.id = v.cliente_id WHERE v.estado <> 'CANCELADO' AND coalesce(trim(v.carta_porte), '') <> ''
    ) x GROUP BY clave, tipo HAVING count(*) > 1 ORDER BY clave LIMIT 50`;
}

/**
 * FB-329: viajes con la CTG o el remito repetido (mismo criterio que FB-312: la CTG en cualquier viaje; el remito, para el
 * mismo cliente; sin los anulados). Devuelve, por viaje, qué número es y en qué otros viajes está.
 */
export async function viajesRepetidos(soloIds?: number[]): Promise<Map<number, { tipo: string; numero: string; otros: { id: number; numero: number }[] }>> {
  const filas = await prisma.$queryRaw<{ id: number; numero: number; tipo: string; clave: string; carta: string }[]>`
    SELECT id, numero, tipo, clave, carta FROM (
      SELECT v.id, v.numero, v.carta_porte AS carta,
        CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN 'CTG' ELSE 'Remito' END AS tipo,
        CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g')
          ELSE upper(regexp_replace(trim(v.carta_porte), '[[:space:]]+', ' ', 'g')) || ' · ' || v.cliente_id END AS clave
      FROM viajes v WHERE v.estado <> 'CANCELADO' AND coalesce(trim(v.carta_porte), '') <> ''
    ) x WHERE (tipo, clave) IN (
      SELECT tipo, clave FROM (
        SELECT CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN 'CTG' ELSE 'Remito' END AS tipo,
          CASE WHEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g') ~ '^[0-9]{10,}$' AND v.carta_porte ~ '^[0-9 .-]+$' THEN regexp_replace(v.carta_porte, '[^0-9]', '', 'g')
            ELSE upper(regexp_replace(trim(v.carta_porte), '[[:space:]]+', ' ', 'g')) || ' · ' || v.cliente_id END AS clave
        FROM viajes v WHERE v.estado <> 'CANCELADO' AND coalesce(trim(v.carta_porte), '') <> ''
      ) y GROUP BY tipo, clave HAVING count(*) > 1
    ) ORDER BY numero`;
  const grupos = new Map<string, typeof filas>();
  for (const f of filas) grupos.set(`${f.tipo}|${f.clave}`, [...(grupos.get(`${f.tipo}|${f.clave}`) ?? []), f]);
  const r = new Map<number, { tipo: string; numero: string; otros: { id: number; numero: number }[] }>();
  for (const g of grupos.values()) for (const f of g) if (!soloIds || soloIds.includes(f.id)) r.set(f.id, { tipo: f.tipo, numero: f.carta.trim(), otros: g.filter((x) => x.id !== f.id).map((x) => ({ id: x.id, numero: x.numero })) });
  return r;
}

/**
 * FB-323: por qué un viaje ya no se puede editar (null = se puede). Se editan todos, también los finalizados, hasta que
 * entran en una liquidación (que no esté anulada). Los anulados no se editan.
 */
export async function motivoNoEditable(db: Tx | typeof prisma, v: { id: number; estado: string; liquidacionId: number | null }): Promise<string | null> {
  if (v.estado === "CANCELADO") return "El viaje está anulado: no se puede modificar";
  const item = v.liquidacionId ? null : await db.liquidacionItem.findFirst({ where: { viajeId: v.id, liquidacion: { estado: { not: "ANULADA" } } }, select: { liquidacion: { select: { numero: true } } } });
  const liq = v.liquidacionId ? await db.liquidacion.findUnique({ where: { id: v.liquidacionId }, select: { numero: true, estado: true } }) : item?.liquidacion ?? null;
  if (liq && (!("estado" in liq) || liq.estado !== "ANULADA")) return `El viaje ya está en la liquidación L-${String(liq.numero).padStart(5, "0")}: no se puede modificar`;
  return null;
}

export async function guardarViaje(entrada: EntradaViaje, id: number | null, usuarioId: number): Promise<Resultado> {
  const { datos, errores } = parsearViaje(entrada);
  if (Object.keys(errores).length) return { ok: false, errores };

  return prisma.$transaction(async (tx) => {
    const actual = id ? await tx.viaje.findUnique({ where: { id } }) : null;
    if (id && !actual) return { ok: false as const, errores: { _: "Viaje inexistente" } };
    // FB-323: también los finalizados, hasta que se liquidan
    const noEditable = actual ? await motivoNoEditable(tx, actual) : null;
    if (noEditable) return { ok: false as const, errores: { _: noEditable } };
    if (actual && actual.estado !== "PENDIENTE" && datos.tipoTransporte === "PROPIO" && (!datos.unidadId || !datos.choferId))
      return { ok: false as const, errores: { _: "Un viaje asignado debe tener equipo y chofer" } };
    // FB-309: un viaje creado desde una orden de carga se completa eligiendo el cliente real
    if (actual?.aCompletar && (await tx.cliente.findUnique({ where: { id: datos.clienteId } }))?.razonSocial === CLIENTE_A_COMPLETAR)
      return { ok: false as const, errores: { clienteId: "Elegí el cliente del viaje (lo cargado desde la orden de carga es provisorio)" } };

    const e: Errores = {};
    const { destino, unidad } = await validarReferencias(tx, datos, id, e);
    if (Object.keys(e).length) return { ok: false as const, errores: e };

    // El viaje guarda el camión y acoplado del equipo en el momento de asignarlo: si después se cambia el
    // acoplado del equipo, los viajes ya cargados conservan con qué se hicieron.
    const mismoEquipo = actual && actual.unidadId === datos.unidadId;
    const camionId = datos.tipoTransporte === "CONTRATADO" ? null : mismoEquipo ? actual!.camionId : unidad?.camionId ?? null;
    const acopladoId = datos.tipoTransporte === "CONTRATADO" ? null : mismoEquipo ? actual!.acopladoId : unidad?.acopladoId ?? null;

    // FB-144: con «Se afora», las tarifas por tonelada van sobre las toneladas de aforo (si no vino el campo, las guardadas)
    const tnAforo = entrada.aforo !== undefined ? (datos.aforo ? datos.toneladasAforo : null) : actual ? aforoDe(actual) : null;
    const { importe, fletero } = importesViaje({
      toneladas: datos.toneladas, toneladasDestino: datos.toneladasDestino, toneladasAforo: tnAforo,
      clienteModalidad: datos.tarifaClienteModalidad, clienteValor: datos.tarifaClienteValor,
      fleteroModalidad: datos.tarifaFleteroModalidad, fleteroValor: datos.tarifaFleteroValor,
      choferModalidad: null, choferValor: null,
    });
    // La tarifa del chofer nunca puede superar la del cliente (FB-048): con la misma modalidad se comparan los
    // valores; con modalidades distintas, los importes (si hay toneladas para calcularlos)
    if (datos.tipoTransporte === "PROPIO" && datos.tarifaChoferValor && datos.tarifaClienteValor) {
      const ch = new Decimal(datos.tarifaChoferValor), cl = new Decimal(datos.tarifaClienteValor);
      const tnT = toneladasLiquidables(datos.toneladas, datos.toneladasDestino, tnAforo);
      const icl = calcularImporte(datos.tarifaClienteModalidad, datos.tarifaClienteValor, { toneladas: tnT });
      const ich = calcularImporte(datos.tarifaChoferModalidad, datos.tarifaChoferValor, { toneladas: tnT });
      const mayor = datos.tarifaChoferModalidad === datos.tarifaClienteModalidad ? ch.gt(cl) : icl.gt(0) && ich.gt(icl);
      if (mayor) return { ok: false as const, errores: { tarifaChoferValor: "La tarifa del chofer no puede ser mayor que la tarifa del cliente" } };
    }
    // Monto del chofer por el viaje y comisión ESTIMADA con el % de hoy de su ficha (la definitiva, en la liquidación)
    const importeChofer = calcularImporte(datos.tarifaChoferModalidad, datos.tarifaChoferValor, { toneladas: toneladasLiquidables(datos.toneladas, datos.toneladasDestino, tnAforo) });
    const pct = datos.choferId && datos.tarifaChoferModalidad ? await porcentajeChofer(tx, datos.choferId) : null;
    const comision = comisionSobreTarifa(importeChofer, pct);

    // Estado automático (FB-031): con el equipo completo (equipo + chofer, o fletero) el viaje queda En viaje;
    // con las toneladas de descarga en destino queda Finalizado (y el camión y el acoplado vuelven a Disponible).
    const asignado = datos.tipoTransporte === "CONTRATADO" ? !!datos.transportistaId : !!(datos.unidadId && datos.choferId);
    const descargado = !!datos.toneladasDestino && Number(datos.toneladasDestino) > 0;
    if (descargado && asignado && !(datos.toneladas && Number(datos.toneladas) > 0)) return { ok: false as const, errores: { toneladas: "Para cerrar el viaje con la descarga, informá también las toneladas de origen" } };
    // El viaje de retorno queda Pendiente hasta que se informan las toneladas de origen (FB-041)
    const cargado = !datos.viajeIdaId || (!!datos.toneladas && Number(datos.toneladas) > 0);
    // FB-323: un viaje finalizado sigue finalizado al corregirlo (no vuelve a «en viaje» ni mueve el estado de los equipos)
    const estado = actual?.estado === "FINALIZADO" ? "FINALIZADO" : asignado && cargado ? (descargado ? "FINALIZADO" : "EN_VIAJE") : "PENDIENTE";
    // Facturado: no se puede cambiar el cliente ni lo que cambia el importe del flete (habría que corregir la factura)
    if (actual?.facturaId && (datos.clienteId !== actual.clienteId || !importe.eq(new Decimal(actual.importe.toString()))))
      return { ok: false as const, errores: { _: "El viaje ya está facturado: no se puede cambiar el cliente ni lo que cambia el importe del flete (toneladas o tarifa del cliente). Anulá primero la factura." } };
    if (datos.tieneRetorno === "NO" && actual?.retornoEstado === "CONFIRMADO") return { ok: false as const, errores: { tieneRetorno: "Este viaje ya tiene un viaje de retorno cargado" } };
    const retornoEstado = datos.viajeIdaId ? "NO_APLICA"
      : datos.tieneRetorno === "SI" ? (actual?.retornoEstado === "CONFIRMADO" || actual?.retornoEstado === "ANULADO" ? actual.retornoEstado : "PENDIENTE")
      : datos.tieneRetorno === "NO" ? (actual?.retornoEstado === "VACIO" ? "VACIO" : "SIN_RETORNO")
      : actual?.retornoEstado ?? (destino?.zona?.requiereRetorno ? "PENDIENTE" : "NO_APLICA");

    // FB-132: un movimiento interno lleva el RTO del talonario interno (año-correlativo, ej. 2026-01): se asigna al
    // marcarlo (o si quedó sin número); después se respeta el que tenga
    let cartaPorte = entrada.cartaPorte === undefined && actual ? actual.cartaPorte : datos.cartaPorte; // sin el campo, no se borra
    if (entrada.movimientoInterno !== undefined && datos.movimientoInterno && (!actual?.movimientoInterno || !cartaPorte)) cartaPorte = await siguienteRtoInterno(tx, datos.fecha);
    // FB-312: la CTG no se repite en ningún viaje; el remito, no para el mismo cliente (sin contar los anulados)
    if (cartaPorte) {
      const otro = await cartaPorteRepetida(tx, cartaPorte, datos.clienteId, actual?.id ?? null);
      if (otro) return { ok: false as const, errores: { cartaPorte: esCtg(cartaPorte) ? `La CTG ${cartaPorte} ya está cargada en el viaje ${numeroViaje(otro.numero)} (${otro.cliente})` : `El remito ${cartaPorte} ya está cargado para este cliente en el viaje ${numeroViaje(otro.numero)}` } };
    }

    const data = {
      fecha: datos.fecha, clienteId: datos.clienteId, origenId: datos.origenId, destinoId: datos.destinoId, productoId: datos.productoId,
      toneladas: datos.toneladas, toneladasDestino: datos.toneladasDestino, unidadId: datos.unidadId, camionId, acopladoId, choferId: datos.choferId,
      tarifaId: null, tarifaModalidad: datos.tarifaClienteModalidad, tarifaValor: datos.tarifaClienteValor, importeManual: false, importe: importe.toString(),
      fleteroModalidad: datos.tarifaFleteroModalidad, fleteroValor: datos.tarifaFleteroValor, fleteroImporte: fletero.toString(),
      tarifaChoferModalidad: datos.tarifaChoferModalidad, tarifaChoferValor: datos.tarifaChoferValor, importeChofer: importeChofer.toString(),
      comisionReglaId: null, comisionBase: datos.tarifaChoferModalidad ? PORCENTAJE_TARIFA : null, comisionValor: pct?.toString() ?? null, comisionImporte: comision.toString(),
      comisionPorcentaje: null,
      cartaPorte, observaciones: datos.observaciones, viajeIdaId: datos.viajeIdaId, retornoEstado, estado,
      // Km CTG/RTO (FB-100) y km reales (FB-109): si el formulario no manda el campo, no se tocan los que ya tenía el viaje
      ...(entrada.kmCargados !== undefined ? { kmCargados: datos.kmCargados } : {}),
      ...(entrada.kmReales !== undefined ? { kmReales: datos.kmReales } : {}),
      ...(entrada.tarifaLlena !== undefined ? { tarifaLlena: datos.tarifaLlena, porcentajeTarifa: datos.porcentajeTarifa } : {}),
      ...(entrada.aforo !== undefined ? { aforo: datos.aforo, toneladasAforo: datos.toneladasAforo } : {}),
      ...(entrada.movimientoInterno !== undefined ? { movimientoInterno: datos.movimientoInterno } : {}),
      ...(entrada.vaAPlanta !== undefined ? { vaAPlanta: datos.vaAPlanta } : {}),
      ...(datos.tieneRetorno || datos.viajeIdaId ? { retornoOrigenId: datos.retornoOrigenId, retornoDestinoId: datos.retornoDestinoId } : {}),
      tipoTransporte: datos.tipoTransporte, transportistaId: datos.transportistaId,
      ...(actual?.aCompletar ? { aCompletar: false } : {}), // FB-309: al guardarlo con el cliente real deja de estar «a completar»
      // FB-303: si el formulario no manda el campo, no se tocan
      ...(entrada.fleteroDominio !== undefined || datos.tipoTransporte !== "CONTRATADO" ? { fleteroDominio: datos.fleteroDominio, fleteroAcoplado: datos.fleteroAcoplado, fleteroChofer: datos.fleteroChofer, fleteroChoferCuil: datos.fleteroChoferCuil } : {}),
    };

    const viaje = actual ? await tx.viaje.update({ where: { id: actual.id }, data }) : await tx.viaje.create({ data });
    await aprenderDistancia(tx, datos.origenId, datos.destinoId, datos.kmCargados, usuarioId);

    if (actual && actual.estado !== estado) await tx.historialEstadoViaje.create({ data: { viajeId: viaje.id, estado, usuarioId, observacion: estado === "FINALIZADO" ? "Descarga informada: viaje finalizado" : estado === "EN_VIAJE" ? (datos.viajeIdaId ? "Toneladas de origen cargadas: en viaje" : "Equipo completo: en viaje") : asignado ? "Retorno a la espera de las toneladas de origen" : "Sin equipo completo" } });
    if (!actual) {
      await tx.historialEstadoViaje.create({ data: { viajeId: viaje.id, estado, usuarioId, observacion: datos.viajeIdaId ? "Alta del viaje de retorno" : "Alta del viaje" } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", registroId: viaje.id, despues: viaje }, tx);
    } else {
      const dif = diferencias(actual, viaje);
      if (dif.hayCambios) await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: viaje.id, antes: dif.antes, despues: dif.despues }, tx);
    }
    // Retorno: la ida queda con retorno confirmado; si se desvinculó, vuelve a pendiente.
    if (datos.viajeIdaId) await tx.viaje.update({ where: { id: datos.viajeIdaId }, data: { retornoEstado: "CONFIRMADO" } });
    // FB-047: con «¿tiene retorno? Sí» se crea solo el viaje de retorno (origen: el del retorno o el destino; destino: el
    // elegido), con el mismo equipo y chofer, en Pendiente hasta que se carguen sus toneladas de origen. Mientras siga
    // pendiente y sin toneladas, acompaña los cambios de origen/destino del retorno en la ida.
    if (datos.tieneRetorno === "SI" && !datos.viajeIdaId && datos.retornoDestinoId && retornoEstado !== "ANULADO") {
      const origenRet = datos.retornoOrigenId ?? datos.destinoId;
      const existente = await tx.viaje.findUnique({ where: { viajeIdaId: viaje.id } });
      if (!existente) {
        const ret = await tx.viaje.create({ data: {
          fecha: datos.fecha, clienteId: datos.clienteId, origenId: origenRet, destinoId: datos.retornoDestinoId, productoId: null,
          unidadId: datos.unidadId, camionId, acopladoId, choferId: datos.choferId, tipoTransporte: datos.tipoTransporte, transportistaId: datos.transportistaId,
          fleteroDominio: datos.fleteroDominio, fleteroAcoplado: datos.fleteroAcoplado, fleteroChofer: datos.fleteroChofer, fleteroChoferCuil: datos.fleteroChoferCuil,
          importe: "0", fleteroImporte: "0", importeChofer: "0", comisionImporte: "0",
          viajeIdaId: viaje.id, retornoEstado: "NO_APLICA", estado: "PENDIENTE",
          observaciones: "Retorno creado automáticamente: completá cliente, carga, tarifas y las toneladas de origen.",
        } });
        await tx.historialEstadoViaje.create({ data: { viajeId: ret.id, estado: "PENDIENTE", usuarioId, observacion: `Retorno de ${numeroViaje(viaje.numero)} creado automáticamente` } });
        await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", registroId: ret.id, despues: ret }, tx);
        await tx.viaje.update({ where: { id: viaje.id }, data: { retornoEstado: "CONFIRMADO" } });
      } else if (existente.estado === "PENDIENTE" && !existente.toneladas && (existente.origenId !== origenRet || existente.destinoId !== datos.retornoDestinoId)) {
        await tx.viaje.update({ where: { id: existente.id }, data: { origenId: origenRet, destinoId: datos.retornoDestinoId } });
        await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: existente.id, antes: { origenId: existente.origenId, destinoId: existente.destinoId }, despues: { origenId: origenRet, destinoId: datos.retornoDestinoId } }, tx);
      }
    }
    if (actual?.viajeIdaId && actual.viajeIdaId !== datos.viajeIdaId) await tx.viaje.update({ where: { id: actual.viajeIdaId }, data: { retornoEstado: "PENDIENTE" } });

    // Estado de los equipos acorde al viaje (FB-172: también cuando se cargan las toneladas de origen → «Cargado»)
    const nombreEq = estadoEquipoDeViaje(estado, viaje.toneladas);
    if (nombreEq && actual?.estado !== "FINALIZADO" && (!actual || !mismoEquipo || actual.estado !== estado || estadoEquipoDeViaje(actual.estado, actual.toneladas) !== nombreEq)) {
      for (const eq of [viaje.camionId, viaje.acopladoId]) {
        // Al terminar la ida, el equipo no queda Disponible si sigue en su viaje de retorno (FB-039)
        if (eq && (nombreEq !== "Disponible" || !(await enOtroViajeActivo(tx, eq, viaje.id)))) await sincronizarEstadoEquipo(tx, eq, nombreEq, `Viaje ${numeroViaje(viaje.numero)}: ${infoEstado(estado).nombre}`, usuarioId);
      }
    }
    // Si se cambió el equipo, el anterior queda libre
    if (actual && !mismoEquipo && ESTADOS_ACTIVOS.includes(actual.estado as EstadoViaje)) {
      for (const eq of [actual.camionId, actual.acopladoId]) if (eq && eq !== viaje.camionId && eq !== viaje.acopladoId && !(await enOtroViajeActivo(tx, eq, viaje.id))) await sincronizarEstadoEquipo(tx, eq, "Disponible", `Viaje ${numeroViaje(viaje.numero)}: se cambió el equipo`, usuarioId);
    }
    return { ok: true as const, id: viaje.id };
  });
}

/** Estados del equipo que pone un viaje (los que no son de Flota, como «En taller»). */
const ESTADOS_EQUIPO_DE_VIAJE = ["Asignado", "Cargando", "En viaje", "Cargado", "Descargando", "Regresando"];

/** FB-140: tractores y acoplados que figuran «En viaje» (o cargando, regresando…) sin ningún viaje en curso quedan
 *  Disponibles, con su motivo en el historial del equipo. Se corre al abrir el tablero; si no hay nada que reparar,
 *  no escribe nada. Devuelve cuántos reparó. */
export async function repararEquiposSinViaje(usuarioId: number): Promise<number> {
  const trabados = await prisma.equipo.findMany({ where: { activo: true, estado: { nombre: { in: ESTADOS_EQUIPO_DE_VIAJE } } }, select: { id: true, estado: { select: { nombre: true } } } });
  if (!trabados.length) return 0;
  return prisma.$transaction(async (tx) => {
    let n = 0;
    for (const e of trabados) {
      if (!(await enOtroViajeActivo(tx, e.id, 0))) { await sincronizarEstadoEquipo(tx, e.id, "Disponible", "Sin viaje en curso", usuarioId); n++; continue; }
      // FB-172: con viaje en curso, el estado que corresponde («En viaje» o «Cargado»); «Descargando» se respeta (es a mano)
      if (e.estado.nombre === "Descargando") continue;
      const v = await tx.viaje.findFirst({ where: { estado: { in: ESTADOS_ACTIVOS }, OR: [{ camionId: e.id }, { acopladoId: e.id }] }, orderBy: { fecha: "desc" }, select: { estado: true, toneladas: true, numero: true } });
      const debe = v ? estadoEquipoDeViaje(v.estado, v.toneladas) : null;
      if (v && debe && debe !== e.estado.nombre) { await sincronizarEstadoEquipo(tx, e.id, debe, `Viaje ${numeroViaje(v.numero)}`, usuarioId); n++; }
    }
    return n;
  });
}

/** ¿El tractor o acoplado está en otro viaje en curso, o en un retorno que espera cargar (por ejemplo, el retorno de este)? */
async function enOtroViajeActivo(tx: Tx, equipoId: number, viajeId: number) {
  return !!(await tx.viaje.findFirst({
    where: {
      id: { not: viajeId },
      AND: [
        { OR: [{ estado: { in: ESTADOS_ACTIVOS } }, { estado: "PENDIENTE", viajeIdaId: { not: null } }] },
        { OR: [{ camionId: equipoId }, { acopladoId: equipoId }] },
      ],
    },
    select: { id: true },
  }));
}

export interface DatosCambioEstado {
  observacion?: string | null;
  toneladas?: string | null;
  toneladasDestino?: string | null;
}

export async function cambiarEstadoViaje(id: number, nuevo: string, usuarioId: number, extra: DatosCambioEstado = {}) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.viaje.findUnique({ where: { id } });
    if (!v) throw new Error("Viaje inexistente");
    if (!puedeTransicionar(v.estado, nuevo)) throw new Error(`No se puede pasar de "${infoEstado(v.estado).nombre}" a "${infoEstado(nuevo).nombre}"`);
    if (nuevo !== "CANCELADO" && v.tipoTransporte === "PROPIO" && (!v.camionId || !v.choferId)) throw new Error("Asigná equipo y chofer antes de avanzar el viaje");
    if (nuevo !== "CANCELADO" && v.tipoTransporte === "CONTRATADO" && !v.transportistaId) throw new Error("Asigná el fletero antes de avanzar el viaje");

    const data: Record<string, unknown> = { estado: nuevo };
    if (extra.toneladas) data.toneladas = extra.toneladas;
    if (extra.toneladasDestino) data.toneladasDestino = extra.toneladasDestino;
    const toneladas = (data.toneladas as string | undefined) ?? v.toneladas?.toString() ?? null;
    const toneladasDestino = (data.toneladasDestino as string | undefined) ?? v.toneladasDestino?.toString() ?? null;
    if (nuevo === "FINALIZADO" && (!toneladas || Number(toneladas) <= 0)) throw new Error("Para finalizar el viaje informá las toneladas de origen");
    // Si cambiaron las toneladas se recalculan los importes con las tarifas guardadas en el viaje.
    if (data.toneladas || data.toneladasDestino) {
      const legado = v.tarifaModalidad === "POR_KM" || v.comisionBase === "KM"; // viajes viejos por km: se conservan
      if (!legado) {
        const imp = importesViaje({
          toneladas, toneladasDestino, toneladasAforo: aforoDe(v),
          clienteModalidad: v.tarifaModalidad, clienteValor: v.tarifaValor?.toString() ?? null,
          fleteroModalidad: v.fleteroModalidad, fleteroValor: v.fleteroValor?.toString() ?? null,
          choferModalidad: v.comisionBase, choferValor: v.comisionValor?.toString() ?? null,
        });
        if (!v.importeManual) data.importe = imp.importe.toString();
        data.fleteroImporte = imp.fletero.toString();
        if (v.tarifaChoferModalidad) {
          const ic = calcularImporte(v.tarifaChoferModalidad, v.tarifaChoferValor?.toString() ?? null, { toneladas: toneladasLiquidables(toneladas, toneladasDestino, aforoDe(v)) });
          data.importeChofer = ic.toString();
          data.comisionImporte = comisionSobreTarifa(ic, v.comisionValor).toString();
        } else data.comisionImporte = imp.comision.toString();
      }
    }
    await tx.viaje.update({ where: { id }, data });
    await tx.historialEstadoViaje.create({ data: { viajeId: id, estado: nuevo, usuarioId, observacion: extra.observacion?.slice(0, 500) || null } });
    await auditar({ usuarioId, operacion: "CAMBIO_ESTADO", modulo: "viajes", registroId: id, antes: { estado: v.estado }, despues: { estado: nuevo, ...(extra.observacion ? { observacion: extra.observacion } : {}) } }, tx);

    const nombreEq = estadoEquipoDeViaje(nuevo, data.toneladas !== undefined ? (data.toneladas as never) : v.toneladas);
    if (nombreEq) {
      for (const eq of [v.camionId, v.acopladoId]) if (eq && (nombreEq !== "Disponible" || !(await enOtroViajeActivo(tx, eq, id)))) await sincronizarEstadoEquipo(tx, eq, nombreEq, `Viaje ${numeroViaje(v.numero)}: ${infoEstado(nuevo).nombre}`, usuarioId);
    }
    // Un retorno cancelado deja a la ida con «Retorno anulado» (FB-047); se puede cargar otro retorno o marcarla de nuevo.
    if (nuevo === "CANCELADO" && v.viajeIdaId) {
      await tx.viaje.update({ where: { id: v.viajeIdaId }, data: { retornoEstado: "ANULADO" } });
      await tx.viaje.update({ where: { id }, data: { viajeIdaId: null } });
    }
  });
}

/** Próximo RTO interno del año del viaje (FB-132): «2026-01», «2026-02»… vuelve a 1 cada año. */
export async function siguienteRtoInterno(tx: Tx, fecha: Date): Promise<string> {
  const anio = fecha.getUTCFullYear();
  // Bloqueo dentro de la transacción: dos viajes internos a la vez nunca toman el mismo número
  await tx.$queryRawUnsafe(`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('rto_interno'))) t`);
  const r = await tx.$queryRawUnsafe<{ n: number | null }[]>(
    `SELECT MAX(split_part("carta_porte", '-', 2)::int) AS n FROM "viajes" WHERE "movimiento_interno" AND "carta_porte" ~ $1`, `^${anio}-[0-9]+$`);
  return `${anio}-${String((r[0]?.n ?? 0) + 1).padStart(2, "0")}`;
}

/** Marca manualmente el retorno de un viaje de ida (vacío / sin retorno / pendiente). */
export async function marcarRetorno(idaId: number, estado: "VACIO" | "SIN_RETORNO" | "PENDIENTE", usuarioId: number) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.viaje.findUnique({ where: { id: idaId }, include: { viajeRetorno: true } });
    if (!v) throw new Error("Viaje inexistente");
    if (v.viajeIdaId) throw new Error("Este viaje ya es un retorno");
    if (v.viajeRetorno) throw new Error("El viaje ya tiene un retorno cargado; cancelalo primero si corresponde");
    await tx.viaje.update({ where: { id: idaId }, data: { retornoEstado: estado } });
    await auditar({ usuarioId, operacion: "RETORNO", modulo: "viajes", registroId: idaId, antes: { retornoEstado: v.retornoEstado }, despues: { retornoEstado: estado } }, tx);
  });
}

export async function agregarGasto(viajeId: number, g: { tipo: string; descripcion: string; importe: string; fecha: string }, usuarioId: number): Promise<Errores | null> {
  const e: Errores = {};
  if (!["PEAJE", "VIATICO", "CARGA_DESCARGA", "REPARACION", "OTRO"].includes(g.tipo)) e.tipo = "Tipo inválido"; // FB-161: carga/descarga y reparación en viaje
  const imp = parsearNumero(g.importe);
  if (!imp || imp === "NaN" || Number(imp) <= 0) e.importe = "Importe inválido";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.fecha)) e.fecha = "Fecha inválida";
  if (Object.keys(e).length) return e;
  const v = await prisma.viaje.findUnique({ where: { id: viajeId } });
  if (!v) return { _: "Viaje inexistente" };
  if (v.estado === "CANCELADO") return { _: "El viaje está cancelado" };
  await prisma.$transaction(async (tx) => {
    const gasto = await tx.gastoViaje.create({ data: { viajeId, tipo: g.tipo, descripcion: g.descripcion.trim().slice(0, 300) || null, importe: imp!, fecha: new Date(`${g.fecha}T00:00:00Z`), usuarioId } });
    await auditar({ usuarioId, operacion: "GASTO", modulo: "viajes", registroId: viajeId, despues: { gasto: gasto.id, tipo: g.tipo, importe: imp } }, tx);
  });
  return null;
}

/** Los gastos nunca se borran: se anulan (queda el registro y la auditoría). */
export async function anularGasto(gastoId: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const g = await tx.gastoViaje.findUniqueOrThrow({ where: { id: gastoId } });
    if (g.anulado) return;
    await tx.gastoViaje.update({ where: { id: gastoId }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR_GASTO", modulo: "viajes", registroId: g.viajeId, antes: { gasto: gastoId, importe: g.importe.toString() }, despues: { anulado: true } }, tx);
  });
}

export interface EntradaTarifas {
  tarifaClienteModalidad?: string; tarifaClienteValor?: string;
  tarifaFleteroModalidad?: string; tarifaFleteroValor?: string;
  tarifaChoferModalidad?: string; tarifaChoferValor?: string;
}

/**
 * Cambio de tarifas de un viaje, también finalizado (FB-077). La del cliente se puede cambiar hasta que el viaje
 * tenga factura; la del chofer, hasta que esté en una liquidación; la del fletero, siempre. Se recalculan los importes
 * con las toneladas del viaje y queda auditado. Un viaje cancelado o viejo por km no se toca.
 */
export async function cambiarTarifasViaje(id: number, x: EntradaTarifas, usuarioId: number): Promise<Resultado> {
  return prisma.$transaction(async (tx) => {
    const v = await tx.viaje.findUnique({ where: { id }, include: { liquidacion: { select: { numero: true } } } });
    if (!v) return { ok: false as const, errores: { _: "Viaje inexistente" } };
    if (v.estado === "CANCELADO") return { ok: false as const, errores: { _: "El viaje está cancelado" } };
    if (v.tarifaModalidad === "POR_KM" || v.comisionBase === "KM") return { ok: false as const, errores: { _: "Viaje viejo con tarifa por km: no se puede cambiar desde acá" } };
    const e: Errores = {};
    const modo = (m: string | undefined) => (m === "POR_VIAJE" ? "POR_VIAJE" : "POR_TONELADA");
    const valor = (s: string | undefined, campo: string) => { if (!s?.trim()) return null; const p = parsearNumero(s); if (p === null || p === "NaN" || Number(p) < 0) { e[campo] = "Número inválido"; return null; } return p; };
    const cli = { modalidad: modo(x.tarifaClienteModalidad), valor: valor(x.tarifaClienteValor, "tarifaClienteValor") };
    const fle = { modalidad: modo(x.tarifaFleteroModalidad), valor: valor(x.tarifaFleteroValor, "tarifaFleteroValor") };
    const cho = { modalidad: modo(x.tarifaChoferModalidad), valor: valor(x.tarifaChoferValor, "tarifaChoferValor") };
    if (Object.keys(e).length) return { ok: false as const, errores: e };
    const igual = (m: string | null, val: { toString(): string } | null, n: { modalidad: string; valor: string | null }) =>
      (val === null ? n.valor === null : n.valor !== null && new Decimal(val.toString()).eq(n.valor)) && (n.valor === null || m === n.modalidad);
    const cambiaCliente = !igual(v.tarifaModalidad, v.tarifaValor, cli);
    const cambiaChofer = v.tipoTransporte !== "CONTRATADO" && !igual(v.tarifaChoferModalidad, v.tarifaChoferValor, cho);
    const cambiaFletero = v.tipoTransporte === "CONTRATADO" && !igual(v.fleteroModalidad, v.fleteroValor, fle);
    if (!cambiaCliente && !cambiaChofer && !cambiaFletero) return { ok: false as const, errores: { _: "No hay cambios en las tarifas" } };
    if (cambiaCliente && v.facturaId) e.tarifaClienteValor = "El viaje ya está facturado: la tarifa del cliente no se puede cambiar";
    if (cambiaChofer && v.liquidacionId) e.tarifaChoferValor = `El viaje ya está en la liquidación L-${String(v.liquidacion?.numero ?? "").padStart(5, "0")}: para cambiar la tarifa del chofer, anulala primero`;
    if (Object.keys(e).length) return { ok: false as const, errores: e };

    const tn = toneladasLiquidables(v.toneladas?.toString() ?? null, v.toneladasDestino?.toString() ?? null, aforoDe(v));
    const nCli = cambiaCliente ? cli : { modalidad: v.tarifaModalidad ?? "POR_TONELADA", valor: v.tarifaValor?.toString() ?? null };
    const nCho = cambiaChofer ? cho : { modalidad: v.tarifaChoferModalidad ?? "POR_TONELADA", valor: v.tarifaChoferValor?.toString() ?? null };
    // La tarifa del chofer nunca supera la del cliente (FB-048)
    if (v.tipoTransporte !== "CONTRATADO" && nCho.valor && nCli.valor) {
      const icl = calcularImporte(nCli.modalidad, nCli.valor, { toneladas: tn }), ich = calcularImporte(nCho.modalidad, nCho.valor, { toneladas: tn });
      const mayor = nCho.modalidad === nCli.modalidad ? new Decimal(nCho.valor).gt(nCli.valor) : icl.gt(0) && ich.gt(icl);
      if (mayor) return { ok: false as const, errores: { tarifaChoferValor: "La tarifa del chofer no puede ser mayor que la tarifa del cliente" } };
    }
    const data: Record<string, unknown> = {};
    if (cambiaCliente) Object.assign(data, { tarifaModalidad: cli.valor ? cli.modalidad : null, tarifaValor: cli.valor, importe: calcularImporte(cli.modalidad, cli.valor, { toneladas: tn }).toString(), importeManual: false, tarifaId: null });
    if (cambiaFletero) Object.assign(data, { fleteroModalidad: fle.valor ? fle.modalidad : null, fleteroValor: fle.valor, fleteroImporte: calcularImporte(fle.modalidad, fle.valor, { toneladas: tn }).toString() });
    if (cambiaChofer) {
      const importeChofer = calcularImporte(cho.modalidad, cho.valor, { toneladas: tn });
      // Comisión estimada con el % ya guardado en el viaje (o el de hoy de la ficha); la definitiva, en la liquidación
      const pct = v.comisionBase === PORCENTAJE_TARIFA && v.comisionValor !== null ? v.comisionValor : v.choferId && cho.valor ? await porcentajeChofer(tx, v.choferId) : null;
      Object.assign(data, {
        tarifaChoferModalidad: cho.valor ? cho.modalidad : null, tarifaChoferValor: cho.valor, importeChofer: importeChofer.toString(),
        comisionBase: cho.valor ? PORCENTAJE_TARIFA : null, comisionValor: cho.valor ? pct?.toString() ?? null : null, comisionImporte: comisionSobreTarifa(importeChofer, cho.valor ? pct : null).toString(),
      });
    }
    const antes = Object.fromEntries(Object.keys(data).map((k) => [k, (v as Record<string, unknown>)[k]]));
    await tx.viaje.update({ where: { id }, data });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: id, antes, despues: { ...data, motivo: "Cambio de tarifas (FB-077)" } }, tx);
    return { ok: true as const, id };
  });
}

/**
 * Anula viajes (FB-121): quedan visibles como «Anulado», con el motivo en su historial, y dejan de contar (facturación,
 * liquidaciones, resultados). Sirve también para viajes ya finalizados (ej. cargados o importados por error). Todo o
 * nada: si alguno no se puede anular, no se anula ninguno y se dice por qué. No se anula un viaje liquidado o facturado
 * (primero se anula esa liquidación o factura), ni una ida cuyo retorno sigue vigente (se anulan los dos juntos o
 * primero el retorno). Si estaba en curso, el camión y el acoplado vuelven a Disponible.
 */
export async function anularViajes(ids: number[], motivo: string, usuarioId: number) {
  const lista = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!lista.length) throw new Error("Elegí al menos un viaje");
  if (!motivo.trim()) throw new Error("Indicá el motivo");
  return prisma.$transaction(async (tx) => {
    const viajes = await tx.viaje.findMany({ where: { id: { in: lista } }, include: { viajeRetorno: true } });
    if (viajes.length !== lista.length) throw new Error("Algún viaje ya no existe: volvé a abrir la lista");
    const errores: string[] = [];
    for (const v of viajes) {
      const n = numeroViaje(v.numero);
      if (v.estado === "CANCELADO") errores.push(`${n}: ya está anulado`);
      if (v.liquidacionId) errores.push(`${n}: está en una liquidación (anulala primero)`);
      if (v.facturaId) errores.push(`${n}: está facturado (anulá primero la factura)`);
      else if (await tx.comprobanteClienteItem.findFirst({ where: { viajeId: v.id, comprobante: { estado: { not: "ANULADO" } } } })) errores.push(`${n}: figura en una factura`);
      if (!v.liquidacionId && await tx.liquidacionItem.findFirst({ where: { viajeId: v.id, liquidacion: { estado: { not: "ANULADA" } } } })) errores.push(`${n}: figura en una liquidación`);
      if (v.viajeRetorno && v.viajeRetorno.estado !== "CANCELADO" && !lista.includes(v.viajeRetorno.id)) errores.push(`${n}: tiene el viaje de retorno ${numeroViaje(v.viajeRetorno.numero)} (anulá los dos juntos o primero el retorno)`);
    }
    if (errores.length) throw new Error(`No se anuló ningún viaje. ${errores.join(" · ")}`);
    const obs = `Anulado: ${motivo.trim()}`.slice(0, 500);
    const liberar = new Set<number>();
    for (const v of viajes) {
      await tx.viaje.update({ where: { id: v.id }, data: { estado: "CANCELADO" } });
      await tx.historialEstadoViaje.create({ data: { viajeId: v.id, estado: "CANCELADO", usuarioId, observacion: obs } });
      await auditar({ usuarioId, operacion: "ANULAR", modulo: "viajes", registroId: v.id, antes: { estado: v.estado }, despues: { estado: "CANCELADO", motivo: motivo.trim() } }, tx);
      // Un viaje en curso (o un retorno que espera cargar) ocupaba el camión y el acoplado
      if (ESTADOS_ACTIVOS.includes(v.estado as EstadoViaje) || (v.estado === "PENDIENTE" && v.viajeIdaId)) for (const eq of [v.camionId, v.acopladoId]) if (eq) liberar.add(eq);
      // Un retorno anulado deja a su ida con «Retorno anulado» (como al cancelarlo, FB-047)
      if (v.viajeIdaId && !lista.includes(v.viajeIdaId)) {
        await tx.viaje.update({ where: { id: v.viajeIdaId }, data: { retornoEstado: "ANULADO" } });
        await tx.viaje.update({ where: { id: v.id }, data: { viajeIdaId: null } });
      }
    }
    // Recién con todos anulados: vuelven a Disponible si no quedaron en otro viaje (el orden no importa)
    for (const eq of liberar) if (!(await enOtroViajeActivo(tx, eq, 0))) await sincronizarEstadoEquipo(tx, eq, "Disponible", "Viaje anulado", usuarioId);
    return viajes.length;
  }, { timeout: 120000, maxWait: 20000 });
}

/** FB-167: marca o quita «Ingreso en planta» (también en viajes finalizados: no cambia importes). No se puede quitar si
 *  el viaje ya tiene su ingreso a planta. Auditado. */
export async function marcarIngresoPlanta(viajeId: number, marcar: boolean, usuarioId: number): Promise<string | null> {
  const v = await prisma.viaje.findUnique({ where: { id: viajeId }, include: { ingresoPlanta: true } });
  if (!v) return "Viaje inexistente";
  if (v.estado === "CANCELADO") return "El viaje está anulado";
  if (!marcar && v.ingresoPlanta && !v.ingresoPlanta.anulado) return "El viaje ya tiene su ingreso a planta";
  if (v.vaAPlanta === marcar) return null;
  await prisma.$transaction(async (tx) => {
    await tx.viaje.update({ where: { id: viajeId }, data: { vaAPlanta: marcar } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: viajeId, antes: { vaAPlanta: v.vaAPlanta }, despues: { vaAPlanta: marcar } }, tx);
  });
  return null;
}
