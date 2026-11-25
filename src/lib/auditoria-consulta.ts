// Consulta de la auditoría (pantalla y exportación comparten los mismos filtros).
import type { Prisma } from "@/generated/prisma/client";

export const OPERACIONES_SEGURIDAD = ["LOGIN", "LOGIN_FALLIDO", "BLOQUEO", "CAMBIO_CLAVE", "CERRAR_SESIONES", "PERMISOS", "DESCARGAR_BACKUP"];

export interface FiltroAuditoria { desde?: string; hasta?: string; modulo?: string; usuario?: string; operacion?: string; registro?: string; seguridad?: string }

const fechaValida = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

/** Fechas en hora de Argentina (UTC−3): "hasta" incluye todo ese día. */
export function whereAuditoria(f: FiltroAuditoria): Prisma.AuditoriaWhereInput {
  const desde = fechaValida(f.desde), hasta = fechaValida(f.hasta);
  return {
    ...(desde || hasta ? { fecha: { ...(desde ? { gte: new Date(`${desde}T00:00:00-03:00`) } : {}), ...(hasta ? { lt: new Date(new Date(`${hasta}T00:00:00-03:00`).getTime() + 86400000) } : {}) } } : {}),
    ...(f.modulo ? { modulo: f.modulo } : {}),
    ...(f.usuario && /^\d+$/.test(f.usuario) ? { usuarioId: Number(f.usuario) } : {}),
    ...(f.operacion ? { operacion: f.operacion } : f.seguridad ? { operacion: { in: OPERACIONES_SEGURIDAD } } : {}),
    ...(f.registro ? { registroId: f.registro.trim() } : {}),
  };
}

export const NOMBRE_OPERACION: Record<string, string> = {
  AVISO_ACTUALIZACION: "Aviso de actualización", AVISO_CANCELADO: "Aviso de actualización cancelado",
  CREAR: "Alta", ALTA: "Alta", EDITAR: "Modificación", ACTUALIZAR: "Modificación", ANULAR: "Anulación", ACTIVAR: "Activación", DESACTIVAR: "Desactivación",
  CAMBIO_ESTADO: "Cambio de estado", EXPORTAR: "Exportación", IMPORTAR: "Importación", LOGIN: "Ingreso al sistema", LOGIN_FALLIDO: "Ingreso fallido",
  BLOQUEO: "Bloqueo por intentos", CAMBIO_CLAVE: "Cambio de contraseña", CERRAR_SESIONES: "Cierre de sesiones", PERMISOS: "Cambio de permisos",
  DESCARGAR_BACKUP: "Descarga de backup",
};
export const nombreOperacion = (o: string) => NOMBRE_OPERACION[o] ?? o.charAt(0) + o.slice(1).toLowerCase().replace(/_/g, " ");
