// FB-286: quién tiene el sistema abierto (cada pantalla abierta consulta el aviso cada 30 s y eso deja la sesión «activa»)
// y aviso de actualización: cartel con cuenta regresiva para todos y, a la hora, se cierran las sesiones abiertas antes
// (salvo la de quien avisó, que es quien va a actualizar).
import { prisma } from "./db";
import { auditar } from "./auditoria";

/** Una sesión cuenta como «abierta» si tuvo actividad en los últimos 2 minutos. */
export const MINUTOS_CONECTADO = 2;

/** Marca la actividad de la sesión (como mucho una escritura por minuto). */
export async function registrarActividad(sesion: { id: number; ultimaActividad: Date | null }, ahora = new Date()) {
  if (sesion.ultimaActividad && ahora.getTime() - sesion.ultimaActividad.getTime() < 60000) return;
  await prisma.sesion.update({ where: { id: sesion.id }, data: { ultimaActividad: ahora } }).catch(() => null);
}

export interface Conectado { usuarioId: number; nombre: string; email: string; rol: string; desde: Date; ultima: Date; dispositivos: number; navegador: string }

const navegador = (ua: string | null) => {
  if (!ua) return "—";
  const so = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone / iPad" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [nav, so].filter(Boolean).join(" · ") || "—";
};

/** Usuarios con el sistema abierto ahora (una fila por usuario, con cuántos dispositivos / pestañas de sesión). */
export async function conectadosAhora(ahora = new Date(), minutos = MINUTOS_CONECTADO): Promise<Conectado[]> {
  const ses = await prisma.sesion.findMany({
    where: { expiraEn: { gt: ahora }, ultimaActividad: { gte: new Date(ahora.getTime() - minutos * 60000) } },
    include: { usuario: { select: { nombre: true, email: true, rol: { select: { nombre: true } } } } },
    orderBy: { ultimaActividad: "desc" },
  });
  const por = new Map<number, Conectado>();
  for (const s of ses) {
    const c = por.get(s.usuarioId);
    if (!c) por.set(s.usuarioId, { usuarioId: s.usuarioId, nombre: s.usuario.nombre, email: s.usuario.email, rol: s.usuario.rol.nombre, desde: s.creadoEn, ultima: s.ultimaActividad!, dispositivos: 1, navegador: navegador(s.userAgent) });
    else { c.dispositivos++; if (s.creadoEn < c.desde) c.desde = s.creadoEn; }
  }
  return [...por.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export interface Aviso { id: number; mensaje: string; hora: Date; cerrarSesiones: boolean; usuarioId: number | null }

// El último aviso se guarda unos segundos en memoria: se consulta en cada pedido (validarToken).
let cache: { aviso: Aviso | null; hasta: number } | null = null;
export const olvidarAvisoEnCache = () => { cache = null; };

/** Último aviso no cancelado (pasado o futuro). */
export async function ultimoAviso(): Promise<Aviso | null> {
  if (cache && cache.hasta > Date.now()) return cache.aviso;
  const a = await prisma.avisoActualizacion.findFirst({ where: { cancelado: false }, orderBy: { id: "desc" }, select: { id: true, mensaje: true, hora: true, cerrarSesiones: true, usuarioId: true } });
  cache = { aviso: a, hasta: Date.now() + 10000 };
  return a;
}

/** Aviso a mostrar: el que todavía no llegó a su hora. */
export async function avisoPendiente(ahora = new Date()) {
  const a = await ultimoAviso();
  return a && a.hora > ahora ? a : null;
}

/** ¿Esta sesión quedó cerrada por un aviso de actualización? (abierta antes de la hora, ya pasada, y no es de quien avisó) */
export async function cerradaPorActualizacion(sesion: { usuarioId: number; creadoEn: Date }, ahora = new Date()) {
  const a = await ultimoAviso();
  return !!a && a.cerrarSesiones && a.hora <= ahora && sesion.creadoEn < a.hora && sesion.usuarioId !== a.usuarioId;
}

export async function programarAviso(d: { minutos: number; mensaje: string; cerrarSesiones: boolean }, usuarioId: number, ahora = new Date()) {
  const minutos = Math.round(Number(d.minutos));
  if (!Number.isFinite(minutos) || minutos < 0 || minutos > 120) throw new Error("Elegí en cuántos minutos (de 1 a 120)");
  const mensaje = (d.mensaje.trim() || "Vamos a actualizar el sistema").slice(0, 200);
  const a = await prisma.$transaction(async (tx) => {
    await tx.avisoActualizacion.updateMany({ where: { cancelado: false, hora: { gt: ahora } }, data: { cancelado: true } });
    const x = await tx.avisoActualizacion.create({ data: { mensaje, hora: new Date(ahora.getTime() + minutos * 60000), cerrarSesiones: d.cerrarSesiones, usuarioId } });
    await auditar({ usuarioId, operacion: "AVISO_ACTUALIZACION", modulo: "auth", registroId: x.id, despues: { mensaje, minutos, cerrarSesiones: d.cerrarSesiones } }, tx);
    return x;
  });
  olvidarAvisoEnCache();
  return a;
}

export async function cancelarAviso(usuarioId: number, ahora = new Date()) {
  const r = await prisma.avisoActualizacion.updateMany({ where: { cancelado: false, hora: { gt: ahora } }, data: { cancelado: true } });
  if (r.count) await auditar({ usuarioId, operacion: "AVISO_CANCELADO", modulo: "auth", despues: { cancelados: r.count } });
  olvidarAvisoEnCache();
  return r.count;
}
