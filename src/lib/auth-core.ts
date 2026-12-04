// Lógica de autenticación sin dependencias de Next (testeable).
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { auditar } from "./auditoria";
import { cerradaPorActualizacion, registrarActividad } from "./conectados";
import { permisoHabilitado } from "./permisos-catalogo";

export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;
export const HORAS_SESION = 12;
const BCRYPT_ROUNDS = 11;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const hashPassword = (p: string) => bcrypt.hash(p, BCRYPT_ROUNDS);

export function passwordSegura(p: string): string | null {
  if (p.length < 8) return "La contraseña debe tener al menos 8 caracteres";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "La contraseña debe combinar letras y números";
  return null;
}

// Hash ficticio para igualar tiempos cuando el email no existe.
let hashFicticio: string | null = null;
const obtenerHashFicticio = async () => (hashFicticio ??= await bcrypt.hash("sin-usuario", BCRYPT_ROUNDS));

export type ResultadoLogin =
  | { ok: true; token: string; expiraEn: Date; usuarioId: number }
  | { ok: false; error: string };

/**
 * Límite por dirección IP (además del bloqueo por usuario): frena a quien prueba muchos emails distintos.
 * En memoria del proceso: alcanza para una sola instancia (el caso de este ERP) y se reinicia con la app.
 */
export const MAX_FALLOS_IP = 20;
const fallosIp = new Map<string, { cantidad: number; desde: number }>();
function ipBloqueada(ip: string | null | undefined): number {
  if (!ip) return 0;
  const f = fallosIp.get(ip);
  if (!f) return 0;
  const restante = f.desde + MINUTOS_BLOQUEO * 60000 - Date.now();
  if (restante <= 0) { fallosIp.delete(ip); return 0; }
  return f.cantidad >= MAX_FALLOS_IP ? Math.ceil(restante / 60000) : 0;
}
function registrarFalloIp(ip: string | null | undefined) {
  if (!ip) return;
  const f = fallosIp.get(ip);
  if (!f || f.desde + MINUTOS_BLOQUEO * 60000 < Date.now()) fallosIp.set(ip, { cantidad: 1, desde: Date.now() });
  else f.cantidad++;
  if (fallosIp.size > 5000) fallosIp.delete(fallosIp.keys().next().value!); // no crecer sin límite
}
/** Solo para pruebas. */
export const reiniciarLimiteIp = () => fallosIp.clear();

export async function iniciarSesion(email: string, password: string, meta: { ip?: string | null; userAgent?: string | null } = {}): Promise<ResultadoLogin> {
  const errorGenerico = { ok: false as const, error: "Usuario o contraseña incorrectos" };
  const minIp = ipBloqueada(meta.ip);
  if (minIp) return { ok: false, error: `Demasiados intentos fallidos desde esta conexión. Probá de nuevo en ${minIp} min.` };
  const usuario = await prisma.usuario.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!usuario) {
    await bcrypt.compare(password, await obtenerHashFicticio());
    registrarFalloIp(meta.ip);
    return errorGenerico;
  }
  if (usuario.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
    const min = Math.ceil((usuario.bloqueadoHasta.getTime() - Date.now()) / 60000);
    return { ok: false, error: `Usuario bloqueado por intentos fallidos. Probá de nuevo en ${min} min.` };
  }
  const valido = await bcrypt.compare(password, usuario.passwordHash);
  if (!valido || !usuario.activo) {
    registrarFalloIp(meta.ip);
    await auditar({ usuarioId: usuario.id, operacion: "LOGIN_FALLIDO", modulo: "auth", registroId: usuario.id, despues: { ip: meta.ip ?? null } });
    if (usuario.activo) {
      const intentos = usuario.intentosFallidos + 1;
      const bloquear = intentos >= MAX_INTENTOS;
      await prisma.usuario.update({
        where: { id: usuario.id },
        data: {
          intentosFallidos: bloquear ? 0 : intentos,
          bloqueadoHasta: bloquear ? new Date(Date.now() + MINUTOS_BLOQUEO * 60000) : null,
        },
      });
      if (bloquear) await auditar({ usuarioId: usuario.id, operacion: "BLOQUEO", modulo: "auth", registroId: usuario.id });
    }
    return errorGenerico;
  }
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(Date.now() + HORAS_SESION * 3600000);
  await prisma.$transaction([
    prisma.sesion.create({
      data: { tokenHash: hashToken(token), usuarioId: usuario.id, expiraEn, ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 250) ?? null },
    }),
    prisma.usuario.update({ where: { id: usuario.id }, data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: new Date() } }),
    prisma.sesion.deleteMany({ where: { usuarioId: usuario.id, expiraEn: { lt: new Date() } } }),
  ]);
  await auditar({ usuarioId: usuario.id, operacion: "LOGIN", modulo: "auth", registroId: usuario.id });
  return { ok: true, token, expiraEn, usuarioId: usuario.id };
}

export interface UsuarioSesion {
  id: number;
  nombre: string;
  email: string;
  rolId: number;
  rolCodigo: string;
  rolNombre: string;
  permisos: string[];
  /** FB-319: cajas y bancos que puede ver (ids); null = todas */
  cuentas?: number[] | null;
}

export async function validarToken(token: string | undefined | null): Promise<UsuarioSesion | null> {
  if (!token) return null;
  const sesion = await prisma.sesion.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      usuario: {
        include: {
          rol: { include: { permisos: { include: { permiso: true } } } },
          permisosPropios: { include: { permiso: true } },
        },
      },
    },
  });
  if (!sesion || sesion.expiraEn < new Date() || !sesion.usuario.activo) return null;
  // FB-286: a la hora de un aviso de actualización se cierran las sesiones abiertas antes (salvo la de quien avisó)
  if (await cerradaPorActualizacion(sesion)) {
    await prisma.sesion.deleteMany({ where: { id: sesion.id } });
    return null;
  }
  await registrarActividad(sesion);
  const u = sesion.usuario;
  return {
    id: u.id,
    nombre: u.nombre,
    email: u.email,
    rolId: u.rolId,
    rolCodigo: u.rol.codigo,
    rolNombre: u.rol.nombre,
    permisos: permisosEfectivos(
      u.rol.codigo,
      u.rol.permisos.map((rp) => rp.permiso.codigo),
      u.permisosPropios.map((p) => ({ codigo: p.permiso.codigo, tipo: p.tipo })),
    ),
    cuentas: u.rol.codigo !== "ADMINISTRADOR" && u.cuentasTesoreria.length ? u.cuentasTesoreria : null,
  };
}

/** Cambio de la propia contraseña: exige la actual y cierra las demás sesiones abiertas. */
export async function cambiarPasswordPropia(usuarioId: number, tokenActual: string | null | undefined, actual: string, nueva: string, repetida: string): Promise<{ ok: true } | { ok: false; errores: Record<string, string> }> {
  const u = await prisma.usuario.findUnique({ where: { id: usuarioId } });
  if (!u) return { ok: false, errores: { _: "Usuario inexistente" } };
  if (!(await bcrypt.compare(actual, u.passwordHash))) return { ok: false, errores: { actual: "La contraseña actual no es correcta" } };
  const err = passwordSegura(nueva);
  if (err) return { ok: false, errores: { nueva: err } };
  if (nueva !== repetida) return { ok: false, errores: { repetida: "Las contraseñas no coinciden" } };
  if (nueva === actual) return { ok: false, errores: { nueva: "La nueva contraseña debe ser distinta de la actual" } };
  const keep = tokenActual ? hashToken(tokenActual) : "";
  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({ where: { id: usuarioId }, data: { passwordHash: await hashPassword(nueva) } });
    await tx.sesion.deleteMany({ where: { usuarioId, tokenHash: { not: keep } } });
    await auditar({ usuarioId, operacion: "CAMBIO_CLAVE", modulo: "auth", registroId: usuarioId, despues: { password: "(cambiada por el propio usuario)" } }, tx);
  });
  return { ok: true };
}

/** Cierra las sesiones del usuario salvo la actual ("cerrar sesión en los otros dispositivos"). */
export async function cerrarOtrasSesiones(usuarioId: number, tokenActual: string | null | undefined) {
  const r = await prisma.sesion.deleteMany({ where: { usuarioId, tokenHash: { not: tokenActual ? hashToken(tokenActual) : "" } } });
  if (r.count) await auditar({ usuarioId, operacion: "CERRAR_SESIONES", modulo: "auth", registroId: usuarioId, despues: { cerradas: r.count } });
  return r.count;
}

export async function cerrarSesionToken(token: string | undefined | null) {
  if (!token) return;
  await prisma.sesion.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/**
 * Permisos efectivos = los del rol + los CONCEDIDOS al usuario − los DENEGADOS al usuario.
 * El rol Administrador siempre conserva todos (no admite excepciones).
 */
export function permisosEfectivos(rolCodigo: string, delRol: string[], propios: { codigo: string; tipo: string }[]): string[] {
  // Los módulos deshabilitados (FB-082) no se otorgan a nadie, ni al administrador
  if (rolCodigo === "ADMINISTRADOR") return delRol.filter(permisoHabilitado);
  const set = new Set(delRol);
  for (const p of propios) {
    if (p.tipo === "CONCEDER") set.add(p.codigo);
    else if (p.tipo === "DENEGAR") set.delete(p.codigo);
  }
  return [...set].filter(permisoHabilitado);
}

export function tienePermiso(usuario: Pick<UsuarioSesion, "permisos"> | null, permiso: string | string[]): boolean {
  if (!usuario) return false;
  const lista = Array.isArray(permiso) ? permiso : [permiso];
  return lista.some((p) => usuario.permisos.includes(p));
}
