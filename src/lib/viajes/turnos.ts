// FB-304/305/310: turnos / cupos. Se elige el día (o un rango) y los viajes se agrupan por día y origen: en cada origen el turno es
// un número correlativo (1, 2, 3…), según cuántos viajes tenga. Se puede numerar solo y corregir a mano; además hora y
// N° de cupo (opcionales). El listado del día se baja en Excel.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { infoEstado, numeroViaje } from "./calculos";
import type { Prisma } from "../../generated/prisma/client";
import type { ValorCelda } from "../xlsx";
import { TIPOS_EQUIPO_ORDEN } from "./ordenCargaTipos";

export interface FiltrosTurnos { desde?: string; hasta?: string; destino?: string; cliente?: string; campo?: string; producto?: string }
export const diaValido = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) ? s : null);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const idDe = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** FB-310: rango de fechas (por defecto, hoy; «hasta» no puede ser antes de «desde»; máximo 92 días). */
export function rangoTurnos(f: { desde?: string; hasta?: string; dia?: string }, hoy: string) {
  const desde = diaValido(f.desde) ?? diaValido(f.dia) ?? hoy;
  let hasta = diaValido(f.hasta) ?? diaValido(f.dia) ?? (diaValido(f.desde) ? desde : hoy);
  if (hasta < desde) hasta = desde;
  const max = new Date(utc(desde).getTime() + 91 * 86400000).toISOString().slice(0, 10);
  if (hasta > max) hasta = max;
  return { desde, hasta };
}

/**
 * Viajes del rango (sin anulados) con los filtros (destino, cliente, campo —el campo del viaje o el origen con su
 * nombre— y producto), ordenados por día, origen y N° de turno (los sin turno al final, por N° de viaje).
 */
export async function viajesTurnos(f: FiltrosTurnos & { desde: string; hasta: string }) {
  const where: Prisma.ViajeWhereInput = { fecha: { gte: utc(f.desde), lte: utc(f.hasta) }, estado: { not: "CANCELADO" } };
  if (idDe(f.destino)) where.destinoId = idDe(f.destino)!;
  if (idDe(f.cliente)) where.clienteId = idDe(f.cliente)!;
  if (idDe(f.producto)) where.productoId = idDe(f.producto)!;
  if (idDe(f.campo)) {
    const c = await prisma.campo.findUnique({ where: { id: idDe(f.campo)! }, select: { id: true, nombre: true } });
    where.OR = [{ campoId: idDe(f.campo)! }, ...(c ? [{ origen: { nombre: { equals: c.nombre, mode: "insensitive" as const } } }] : [])];
  }
  const vs = await prisma.viaje.findMany({
    where,
    include: { cliente: { select: { razonSocial: true } }, origen: { select: { id: true, nombre: true } }, destino: { select: { nombre: true } }, producto: { select: { nombre: true } },
      camion: { select: { patente: true, interno: true } }, acoplado: { select: { patente: true, interno: true } }, chofer: { select: { apellido: true, nombre: true, dni: true } }, transportista: { select: { razonSocial: true } }, ordenCarga: { select: { id: true, numero: true, tipoEquipo: true, contratista: true, anulada: true } } },
    orderBy: [{ turnoNumero: { sort: "asc", nulls: "last" } }, { numero: "asc" }],
  });
  return vs.sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.origen.nombre.localeCompare(b.origen.nombre) || a.origenId - b.origenId);
}
/** Viajes de un día (para numerar y guardar los turnos de un origen). */
export const viajesDelDia = (dia: string, f: FiltrosTurnos = {}) => viajesTurnos({ ...f, desde: dia, hasta: dia });
export type ViajeTurno = Awaited<ReturnType<typeof viajesTurnos>>[number];

/** Viajes agrupados por día y origen (cada grupo tiene su propia numeración). */
export function porOrigen(vs: ViajeTurno[]) {
  const m = new Map<string, { dia: string; origenId: number; origen: string; viajes: ViajeTurno[] }>();
  for (const v of vs) {
    const dia = v.fecha.toISOString().slice(0, 10), k = `${dia}|${v.origenId}`;
    if (!m.has(k)) m.set(k, { dia, origenId: v.origenId, origen: v.origen.nombre, viajes: [] });
    m.get(k)!.viajes.push(v);
  }
  return [...m.values()];
}

/** Equipo y chofer del viaje (propio o del fletero, FB-303). */
export function equipoChofer(v: ViajeTurno) {
  const contratado = v.tipoTransporte === "CONTRATADO";
  return {
    camion: (contratado ? v.fleteroDominio : v.camion?.patente ?? v.camion?.interno) ?? "",
    acoplado: (contratado ? v.fleteroAcoplado : v.acoplado?.patente ?? v.acoplado?.interno) ?? "",
    chofer: (contratado ? v.fleteroChofer : v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : null) ?? "",
    dni: contratado ? (v.fleteroChoferCuil ? `CUIL ${v.fleteroChoferCuil.replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3")}` : "") : v.chofer?.dni ? `DNI ${v.chofer.dni}` : "",
    transporte: contratado ? v.transportista?.razonSocial ?? "Fletero" : "Propio",
  };
}

const f10 = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

/** Filas del Excel del día: por origen y N° de turno. */
export function filasTurnos(vs: ViajeTurno[]): ValorCelda[][] {
  return [
    ["Fecha", "Origen", "Turno N°", "Hora", "N° de cupo", "Viaje", "Orden de carga", "Tipo", "Contratista", "Estado", "Cliente", "Destino", "Producto", "Kilos origen", "CTG / remito", "Dominio camión", "Dominio acoplado", "Chofer", "DNI / CUIL chofer", "Transporte"],
    ...porOrigen(vs).flatMap((g) => g.viajes.map((v) => {
      const e = equipoChofer(v);
      const oc = v.ordenCarga && !v.ordenCarga.anulada ? v.ordenCarga : null;
      return [f10(v.fecha), g.origen, v.turnoNumero ?? "", v.turnoHora ?? "", v.turnoCupo ?? "", numeroViaje(v.numero), oc ? `OC-${String(oc.numero).padStart(5, "0")}` : "", oc ? TIPOS_EQUIPO_ORDEN[oc.tipoEquipo] ?? oc.tipoEquipo : "", oc?.contratista ?? "", infoEstado(v.estado).nombre, v.aCompletar ? "A completar" : v.cliente.razonSocial, v.destino.nombre, v.producto?.nombre ?? "", v.toneladas ? Math.round(Number(v.toneladas) * 1000) : "", v.cartaPorte ?? "", e.camion, e.acoplado, e.chofer, e.dni, e.transporte];
    })),
  ];
}

type Fila = { id: number; numero?: string; hora?: string; cupo?: string };

/**
 * Guarda los turnos de un origen en un día: N° (entero, sin repetir dentro del origen), hora y cupo. Un N° vacío
 * borra el turno de ese viaje.
 */
export async function guardarTurnosOrigen(dia: string, origenId: number, filas: Fila[], usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!diaValido(dia)) return { ok: false, error: "Día inválido" };
  const vs = await prisma.viaje.findMany({ where: { id: { in: filas.map((x) => x.id) } }, select: { id: true, numero: true, fecha: true, origenId: true, estado: true, turnoNumero: true, turnoHora: true, turnoCupo: true } });
  if (vs.length !== filas.length || vs.some((v) => v.origenId !== origenId || v.fecha.getTime() !== utc(dia).getTime() || v.estado === "CANCELADO")) return { ok: false, error: "Los viajes cambiaron: recargá la pantalla" };
  const datos: { id: number; turnoNumero: number | null; turnoHora: string | null; turnoCupo: string | null }[] = [];
  const usados = new Map<number, number>();
  for (const x of filas) {
    const v = vs.find((y) => y.id === x.id)!;
    const t = (x.numero ?? "").trim(), hora = (x.hora ?? "").trim(), cupo = (x.cupo ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (t && (!/^\d{1,4}$/.test(t) || Number(t) < 1)) return { ok: false, error: `${numeroViaje(v.numero)}: el turno tiene que ser un número (1, 2, 3…)` };
    if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return { ok: false, error: `${numeroViaje(v.numero)}: hora inválida (HH:MM)` };
    const n = t ? Number(t) : null;
    if (n !== null) {
      if (usados.has(n)) return { ok: false, error: `El turno ${n} está repetido en este origen` };
      usados.set(n, v.id);
    }
    datos.push({ id: v.id, turnoNumero: n, turnoHora: n !== null ? hora || null : null, turnoCupo: n !== null ? cupo || null : null });
  }
  await prisma.$transaction(async (tx) => {
    for (const d of datos) {
      const v = vs.find((y) => y.id === d.id)!;
      if (v.turnoNumero === d.turnoNumero && v.turnoHora === d.turnoHora && v.turnoCupo === d.turnoCupo) continue;
      await tx.viaje.update({ where: { id: d.id }, data: { turnoNumero: d.turnoNumero, turnoHora: d.turnoHora, turnoCupo: d.turnoCupo, turnoFecha: d.turnoNumero !== null ? utc(dia) : null } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: d.id, antes: { turnoNumero: v.turnoNumero, turnoHora: v.turnoHora, turnoCupo: v.turnoCupo }, despues: { turnoNumero: d.turnoNumero, turnoHora: d.turnoHora, turnoCupo: d.turnoCupo } }, tx);
    }
  });
  return { ok: true };
}

/** Numera los viajes de un origen en un día: 1, 2, 3… (respeta el orden de los que ya tenían turno; después los nuevos). */
export async function numerarOrigen(dia: string, origenId: number, usuarioId: number) {
  if (!diaValido(dia)) return { ok: false as const, error: "Día inválido" };
  const vs = (await viajesDelDia(dia)).filter((v) => v.origenId === origenId);
  if (!vs.length) return { ok: false as const, error: "No hay viajes de ese origen ese día" };
  return guardarTurnosOrigen(dia, origenId, vs.map((v, i) => ({ id: v.id, numero: String(i + 1), hora: v.turnoHora ?? "", cupo: v.turnoCupo ?? "" })), usuarioId);
}
