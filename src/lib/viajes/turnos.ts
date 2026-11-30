// FB-304: turnos / cupos de descarga. A cada viaje que todavía no terminó se le carga el turno (fecha, hora y N° de
// cupo) y el listado se descarga en Excel para mandarlo a la planta o al comprador.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { ESTADOS_CERRADOS, infoEstado, numeroViaje } from "./calculos";
import type { Prisma } from "../../generated/prisma/client";
import type { ValorCelda } from "../xlsx";

export interface FiltrosTurnos { destino?: string; cliente?: string; sinTurno?: string; turnoDesde?: string; turnoHasta?: string }
const fechaOk = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);

/** Viajes que todavía no terminaron (sin los anulados), con los filtros de la pantalla. */
export async function viajesParaTurnos(f: FiltrosTurnos = {}) {
  const where: Prisma.ViajeWhereInput = { estado: { notIn: [...ESTADOS_CERRADOS] } };
  if (f.destino && /^\d+$/.test(f.destino)) where.destinoId = Number(f.destino);
  if (f.cliente && /^\d+$/.test(f.cliente)) where.clienteId = Number(f.cliente);
  if (f.sinTurno === "1") where.turnoFecha = null;
  const d = fechaOk(f.turnoDesde), h = fechaOk(f.turnoHasta);
  if (d || h) where.turnoFecha = { ...(d ? { gte: d } : {}), ...(h ? { lte: h } : {}) };
  return prisma.viaje.findMany({
    where,
    include: { cliente: { select: { razonSocial: true } }, origen: { select: { nombre: true } }, destino: { select: { nombre: true } }, producto: { select: { nombre: true } },
      camion: { select: { patente: true, interno: true } }, acoplado: { select: { patente: true, interno: true } }, chofer: { select: { apellido: true, nombre: true, dni: true } }, transportista: { select: { razonSocial: true } } },
    // Primero los que tienen turno (por fecha y hora), después los que no, por fecha del viaje
    orderBy: [{ turnoFecha: { sort: "asc", nulls: "last" } }, { turnoHora: { sort: "asc", nulls: "last" } }, { fecha: "asc" }, { numero: "asc" }],
  });
}
export type ViajeTurno = Awaited<ReturnType<typeof viajesParaTurnos>>[number];

/** Equipo y chofer del viaje (propio o del fletero, FB-303). */
export function equipoChofer(v: ViajeTurno) {
  const contratado = v.tipoTransporte === "CONTRATADO";
  return {
    camion: (contratado ? v.fleteroDominio : v.camion?.patente ?? v.camion?.interno) ?? "",
    acoplado: (contratado ? v.fleteroAcoplado : v.acoplado?.patente ?? v.acoplado?.interno) ?? "",
    chofer: (contratado ? v.fleteroChofer : v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : null) ?? "",
    dni: contratado ? "" : v.chofer?.dni ?? "",
    transporte: contratado ? v.transportista?.razonSocial ?? "Fletero" : "Propio",
  };
}

const f10 = (d: Date | null) => (d ? `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}` : "");

/** Filas del Excel. */
export function filasTurnos(vs: ViajeTurno[]): ValorCelda[][] {
  return [
    ["Fecha turno", "Hora", "N° de cupo / turno", "Viaje", "Fecha viaje", "Estado", "Cliente", "Origen", "Destino", "Producto", "CTG / remito", "Dominio camión", "Dominio acoplado", "Chofer", "DNI chofer", "Transporte"],
    ...vs.map((v) => {
      const e = equipoChofer(v);
      return [f10(v.turnoFecha), v.turnoHora ?? "", v.turnoCupo ?? "", numeroViaje(v.numero), f10(v.fecha), infoEstado(v.estado).nombre, v.cliente.razonSocial, v.origen.nombre, v.destino.nombre, v.producto?.nombre ?? "", v.cartaPorte ?? "", e.camion, e.acoplado, e.chofer, e.dni, e.transporte];
    }),
  ];
}

/** Guarda (o borra, si viene todo vacío) el turno de un viaje. */
export async function guardarTurno(id: number, x: { fecha?: string; hora?: string; cupo?: string }, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = await prisma.viaje.findUnique({ where: { id }, select: { id: true, estado: true, turnoFecha: true, turnoHora: true, turnoCupo: true } });
  if (!v || v.estado === "CANCELADO") return { ok: false, error: "El viaje no existe o está anulado" };
  const fechaTxt = (x.fecha ?? "").trim(), hora = (x.hora ?? "").trim(), cupo = (x.cupo ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  const fecha = fechaTxt ? fechaOk(fechaTxt) : null;
  if (fechaTxt && (!fecha || Number.isNaN(fecha.getTime()))) return { ok: false, error: "Fecha de turno inválida" };
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return { ok: false, error: "Hora inválida (HH:MM)" };
  if (!fecha && (hora || cupo)) return { ok: false, error: "Poné la fecha del turno" };
  const despues = { turnoFecha: fecha, turnoHora: hora || null, turnoCupo: cupo || null };
  await prisma.viaje.update({ where: { id }, data: despues });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: id, antes: { turnoFecha: v.turnoFecha, turnoHora: v.turnoHora, turnoCupo: v.turnoCupo }, despues });
  return { ok: true };
}
