import { prisma } from "./db";
import { auditar } from "./auditoria";
import { hashPassword, passwordSegura } from "./auth-core";

export type Errores = Record<string, string>;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function crearUsuario(d: { nombre: string; email: string; rolId: number; password: string }, actorId: number) {
  const errores: Errores = {};
  const email = d.email.trim().toLowerCase();
  if (!d.nombre.trim()) errores.nombre = "Obligatorio";
  if (!EMAIL_RE.test(email)) errores.email = "Email inválido";
  const pw = passwordSegura(d.password);
  if (pw) errores.password = pw;
  if (!(await prisma.rol.findUnique({ where: { id: d.rolId } }))) errores.rolId = "Rol inválido";
  if (!errores.email && (await prisma.usuario.findUnique({ where: { email } }))) errores.email = "Ya existe un usuario con ese email";
  if (Object.keys(errores).length) return { ok: false as const, errores };
  const u = await prisma.usuario.create({ data: { nombre: d.nombre.trim(), email, rolId: d.rolId, passwordHash: await hashPassword(d.password) } });
  await auditar({ usuarioId: actorId, operacion: "CREAR", modulo: "usuarios", registroId: u.id, despues: { nombre: u.nombre, email, rolId: d.rolId } });
  return { ok: true as const, id: u.id };
}

export async function actualizarUsuario(id: number, d: { nombre: string; rolId: number; activo: boolean; password?: string }, actorId: number) {
  const errores: Errores = {};
  const actual = await prisma.usuario.findUnique({ where: { id }, include: { rol: true } });
  if (!actual) return { ok: false as const, errores: { _: "Usuario inexistente" } };
  if (!d.nombre.trim()) errores.nombre = "Obligatorio";
  const rol = await prisma.rol.findUnique({ where: { id: d.rolId } });
  if (!rol) errores.rolId = "Rol inválido";
  if (id === actorId && !d.activo) errores.activo = "No podés desactivar tu propio usuario";
  if (id === actorId && d.rolId !== actual.rolId) errores.rolId = "No podés cambiar tu propio rol";
  if (d.password) {
    const pw = passwordSegura(d.password);
    if (pw) errores.password = pw;
  }
  // Nunca dejar el sistema sin administradores activos.
  if (actual.rol.codigo === "ADMINISTRADOR" && actual.activo && (!d.activo || rol?.codigo !== "ADMINISTRADOR")) {
    const otros = await prisma.usuario.count({ where: { id: { not: id }, activo: true, rol: { codigo: "ADMINISTRADOR" } } });
    if (!otros) errores._ = "Debe quedar al menos un Administrador activo";
  }
  if (Object.keys(errores).length) return { ok: false as const, errores };
  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id },
      data: {
        nombre: d.nombre.trim(), rolId: d.rolId, activo: d.activo,
        ...(d.password ? { passwordHash: await hashPassword(d.password), intentosFallidos: 0, bloqueadoHasta: null } : {}),
      },
    });
    // Si se desactiva o cambia la clave, se cierran sus sesiones abiertas.
    if (!d.activo || d.password) await tx.sesion.deleteMany({ where: { usuarioId: id } });
    await auditar({
      usuarioId: actorId, operacion: "EDITAR", modulo: "usuarios", registroId: id,
      antes: { nombre: actual.nombre, rolId: actual.rolId, activo: actual.activo },
      despues: { nombre: d.nombre.trim(), rolId: d.rolId, activo: d.activo, ...(d.password ? { password: "(cambiada)" } : {}) },
    }, tx);
  });
  return { ok: true as const, id };
}

export async function guardarPermisosRol(rolId: number, permisos: string[], actorId: number) {
  const rol = await prisma.rol.findUnique({ where: { id: rolId }, include: { permisos: { include: { permiso: true } } } });
  if (!rol) throw new Error("Rol inexistente");
  if (rol.codigo === "ADMINISTRADOR") throw new Error("El rol Administrador siempre tiene todos los permisos");
  const validos = await prisma.permiso.findMany({ where: { codigo: { in: permisos } } });
  const antes = rol.permisos.map((p) => p.permiso.codigo).sort();
  const despues = validos.map((p) => p.codigo).sort();
  await prisma.$transaction(async (tx) => {
    await tx.rolPermiso.deleteMany({ where: { rolId } });
    await tx.rolPermiso.createMany({ data: validos.map((p) => ({ rolId, permisoId: p.id })) });
    await auditar({
      usuarioId: actorId, operacion: "PERMISOS", modulo: "roles", registroId: rolId,
      antes: { quitados: antes.filter((p) => !despues.includes(p)) }, despues: { agregados: despues.filter((p) => !antes.includes(p)) },
    }, tx);
  });
}
