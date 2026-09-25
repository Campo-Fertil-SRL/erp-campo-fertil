import { prisma } from "./db";
import { auditar } from "./auditoria";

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

/** Cambia el estado de un equipo cerrando el tramo vigente y abriendo uno nuevo (historial inmutable). */
export async function cambiarEstadoEquipo(p: { equipoId: number; estadoId: number; motivo: string | null; usuarioId: number; fecha?: Date }) {
  const fecha = p.fecha ?? new Date();
  return prisma.$transaction(async (tx) => {
    const equipo = await tx.equipo.findUnique({ where: { id: p.equipoId }, include: { estado: true } });
    if (!equipo) throw new Error("Equipo inexistente");
    const estado = await tx.estadoEquipo.findFirst({ where: { id: p.estadoId, activo: true } });
    if (!estado) throw new Error("Estado inválido");
    if (equipo.estadoId === p.estadoId) throw new Error("El equipo ya está en ese estado");
    const vigente = await tx.historialEstadoEquipo.findFirst({ where: { equipoId: p.equipoId, hasta: null }, orderBy: { desde: "desc" } });
    if (vigente && fecha < vigente.desde) throw new Error("La fecha no puede ser anterior al inicio del estado actual");
    if (vigente) await tx.historialEstadoEquipo.update({ where: { id: vigente.id }, data: { hasta: fecha } });
    await tx.historialEstadoEquipo.create({ data: { equipoId: p.equipoId, estadoId: p.estadoId, desde: fecha, motivo: p.motivo, usuarioId: p.usuarioId } });
    await tx.equipo.update({ where: { id: p.equipoId }, data: { estadoId: p.estadoId } });
    await auditar(
      { usuarioId: p.usuarioId, operacion: "CAMBIO_ESTADO", modulo: "flota", registroId: p.equipoId, antes: { estado: equipo.estado.nombre }, despues: { estado: estado.nombre, motivo: p.motivo } },
      tx,
    );
  });
}

export const CATEGORIA_A_SLUG: Record<string, string> = { CAMION: "camiones", ACOPLADO: "acoplados", OTRO: "equipos" };
