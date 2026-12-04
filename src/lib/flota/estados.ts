import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { prioridadPorEstado } from "./prioridad";

export interface TramoEstado {
  desde: Date;
  hasta: Date | null;
  cuentaParado: boolean;
}

/**
 * Días (con decimales) que un equipo estuvo en estados que "cuentan como parado"
 * dentro de la ventana [inicio, fin]. Los tramos abiertos (hasta = null) llegan hasta `fin`.
 */
export function diasParado(tramos: TramoEstado[], inicio: Date, fin: Date): number {
  let ms = 0;
  for (const t of tramos) {
    if (!t.cuentaParado) continue;
    const a = Math.max(t.desde.getTime(), inicio.getTime());
    const b = Math.min((t.hasta ?? fin).getTime(), fin.getTime());
    if (b > a) ms += b - a;
  }
  return Math.round((ms / 86400000) * 10) / 10;
}

interface CambioEstado {
  equipoId: number;
  estadoId: number;
  motivo: string | null;
  usuarioId: number;
  fecha?: Date;
}

/** Cambia el estado de un equipo dentro de una transacción existente (historial inmutable). */
export async function cambiarEstadoEquipoTx(tx: Tx, p: CambioEstado, opciones: { siYaEsta?: "error" | "ignorar" } = {}) {
  const fecha = p.fecha ?? new Date();
  const equipo = await tx.equipo.findUnique({ where: { id: p.equipoId }, include: { estado: true } });
  if (!equipo) throw new Error("Equipo inexistente");
  const estado = await tx.estadoEquipo.findFirst({ where: { id: p.estadoId, activo: true } });
  if (!estado) throw new Error("Estado inválido");
  if (equipo.estadoId === p.estadoId) {
    if (opciones.siYaEsta === "ignorar") return;
    throw new Error("El equipo ya está en ese estado");
  }
  const vigente = await tx.historialEstadoEquipo.findFirst({ where: { equipoId: p.equipoId, hasta: null }, orderBy: { desde: "desc" } });
  if (vigente && fecha < vigente.desde) throw new Error("La fecha no puede ser anterior al inicio del estado actual");
  if (vigente) await tx.historialEstadoEquipo.update({ where: { id: vigente.id }, data: { hasta: fecha } });
  await tx.historialEstadoEquipo.create({ data: { equipoId: p.equipoId, estadoId: p.estadoId, desde: fecha, motivo: p.motivo, usuarioId: p.usuarioId } });
  await tx.equipo.update({ where: { id: p.equipoId }, data: { estadoId: p.estadoId } });
  if (equipo.categoria === "CAMION") await prioridadPorEstado(tx, p.equipoId, estado.nombre); // FB-172
  await auditar(
    { usuarioId: p.usuarioId, operacion: "CAMBIO_ESTADO", modulo: "flota", registroId: p.equipoId, antes: { estado: equipo.estado.nombre }, despues: { estado: estado.nombre, motivo: p.motivo } },
    tx,
  );
}

/** Cambia el estado de un equipo cerrando el tramo vigente y abriendo uno nuevo. */
export async function cambiarEstadoEquipo(p: CambioEstado) {
  return prisma.$transaction((tx) => cambiarEstadoEquipoTx(tx, p));
}

/** Sincroniza el estado del equipo por NOMBRE de estado (usado por viajes). Si el estado no existe o está inactivo, no hace nada. */
export async function sincronizarEstadoEquipo(tx: Tx, equipoId: number, nombreEstado: string, motivo: string, usuarioId: number) {
  const estado = await tx.estadoEquipo.findFirst({ where: { nombre: nombreEstado, activo: true } });
  if (!estado) return;
  await cambiarEstadoEquipoTx(tx, { equipoId, estadoId: estado.id, motivo, usuarioId }, { siYaEsta: "ignorar" });
}

export const CATEGORIA_A_SLUG: Record<string, string> = { CAMION: "camiones", ACOPLADO: "acoplados", OTRO: "equipos", MOVILIDAD: "movilidades" };

/** FB-145: en tractores y acoplados el estado lo cambian los viajes; a mano solo se marca taller (mantenimiento) o
 *  fuera de servicio, y se vuelve a Disponible desde uno de esos. */
export const esEstadoManual = (nombre: string) => /taller|mantenimiento|fuera de servicio|esperando carga|documentaci|descargando/i.test(nombre); // FB-172: también «Descargando» // FB-161: paradas por espera de carga o documentación
export function estadosManualesPermitidos<T extends { nombre: string }>(estados: T[], actual: string): T[] {
  return estados.filter((e) => esEstadoManual(e.nombre) || (e.nombre === "Disponible" && esEstadoManual(actual)));
}
