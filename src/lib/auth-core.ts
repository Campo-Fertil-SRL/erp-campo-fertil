// Lógica de autenticación sin dependencias de Next (testeable).
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { auditar } from "./auditoria";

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

export async function iniciarSesion(email: string, password: string, meta: { ip?: string | null; userAgent?: string | null } = {}): Promise<ResultadoLogin> {
  const errorGenerico = { ok: false as const, error: "Email o contraseña incorrectos" };
  const usuario = await prisma.usuario.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!usuario) {
    await bcrypt.compare(password, await obtenerHashFicticio());
    return errorGenerico;
  }
  if (usuario.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
    const min = Math.ceil((usuario.bloqueadoHasta.getTime() - Date.now()) / 60000);
    return { ok: false, error: `Usuario bloqueado por intentos fallidos. Probá de nuevo en ${min} min.` };
  }
  const valido = await bcrypt.compare(password, usuario.passwordHash);
  if (!valido || !usuario.activo) {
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
  };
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
  if (rolCodigo === "ADMINISTRADOR") return delRol;
  const set = new Set(delRol);
  for (const p of propios) {
    if (p.tipo === "CONCEDER") set.add(p.codigo);
    else if (p.tipo === "DENEGAR") set.delete(p.codigo);
  }
  return [...set];
}

export function tienePermiso(usuario: Pick<UsuarioSesion, "permisos"> | null, permiso: string | string[]): boolean {
  if (!usuario) return false;
  const lista = Array.isArray(permiso) ? permiso : [permiso];
  return lista.some((p) => usuario.permisos.includes(p));
}
