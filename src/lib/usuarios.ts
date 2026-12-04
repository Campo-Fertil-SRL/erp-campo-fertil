import { prisma } from "./db";
import { auditar } from "./auditoria";
import { hashPassword, passwordSegura, permisosEfectivos } from "./auth-core";
import { MODULOS, ORDEN_MODULOS, permisoHabilitado } from "./permisos-catalogo";

export type Errores = Record<string, string>;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** FB-241: quien no tiene mail (encargados de campo, choferes) entra con un nombre de usuario: letras sin acentos, números, punto o guion (ej. «ramon», «ramon.gomez», su DNI). */
const USUARIO_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;
export const esUsuarioValido = (s: string) => EMAIL_RE.test(s) || USUARIO_RE.test(s);

export async function crearUsuario(d: { nombre: string; email: string; rolId: number; password: string }, actorId: number) {
  const errores: Errores = {};
  const email = d.email.trim().toLowerCase();
  if (!d.nombre.trim()) errores.nombre = "Obligatorio";
  if (!esUsuarioValido(email)) errores.email = "Escribí un email o un nombre de usuario (sin espacios ni acentos, al menos 3 letras o números)";
  const pw = passwordSegura(d.password);
  if (pw) errores.password = pw;
  if (!(await prisma.rol.findUnique({ where: { id: d.rolId } }))) errores.rolId = "Rol inválido";
  if (!errores.email && (await prisma.usuario.findUnique({ where: { email } }))) errores.email = "Ya existe un usuario con ese email o nombre de usuario";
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

/**
 * Guarda los permisos de un usuario a partir de la lista EFECTIVA elegida en pantalla:
 * se comparan con los de su rol y se guardan solo las diferencias (conceder/denegar).
 */
export async function guardarPermisosUsuario(usuarioId: number, efectivos: string[], actorId: number) {
  if (usuarioId === actorId) throw new Error("No podés modificar tus propios permisos");
  const u = await prisma.usuario.findUnique({ where: { id: usuarioId }, include: { rol: { include: { permisos: { include: { permiso: true } } } }, permisosPropios: { include: { permiso: true } } } });
  if (!u) throw new Error("Usuario inexistente");
  if (u.rol.codigo === "ADMINISTRADOR") throw new Error("Un Administrador tiene siempre todos los permisos; cambiale el rol si necesitás restringirlo");
  const todos = await prisma.permiso.findMany();
  const idDe = new Map(todos.map((p) => [p.codigo, p.id]));
  const delRol = new Set(u.rol.permisos.map((p) => p.permiso.codigo));
  const elegidos = new Set(efectivos.filter((c) => idDe.has(c) && permisoHabilitado(c)));
  // Los módulos deshabilitados para todos (FB-082) no se tocan: se conservan las excepciones que tuvieran
  const excepciones = [
    ...[...elegidos].filter((c) => !delRol.has(c)).map((c) => ({ codigo: c, tipo: "CONCEDER" })),
    ...[...delRol].filter((c) => permisoHabilitado(c) && !elegidos.has(c)).map((c) => ({ codigo: c, tipo: "DENEGAR" })),
    ...u.permisosPropios.filter((p) => !permisoHabilitado(p.permiso.codigo)).map((p) => ({ codigo: p.permiso.codigo, tipo: p.tipo })),
  ];
  const antes = u.permisosPropios.map((p) => `${p.tipo === "CONCEDER" ? "+" : "−"}${p.permiso.codigo}`).sort();
  const despues = excepciones.map((e) => `${e.tipo === "CONCEDER" ? "+" : "−"}${e.codigo}`).sort();
  await prisma.$transaction(async (tx) => {
    await tx.usuarioPermiso.deleteMany({ where: { usuarioId } });
    await tx.usuarioPermiso.createMany({ data: excepciones.map((e) => ({ usuarioId, permisoId: idDe.get(e.codigo)!, tipo: e.tipo })) });
    await auditar({ usuarioId: actorId, operacion: "PERMISOS", modulo: "usuarios", registroId: usuarioId, antes: { excepciones: antes }, despues: { excepciones: despues } }, tx);
  });
  return excepciones.length;
}

/**
 * Secciones del ERP habilitadas para un usuario (FB-076): una por grupo del menú (Transporte, Choferes, Agricultura,
 * Ganadería, Flota…). Habilitar una sección le da los permisos que el rol tiene en ella (o, si el rol no tiene
 * ninguno, solo «ver» de sus pantallas); deshabilitarla le quita todos los permisos de esa sección. Se guarda como
 * excepciones del usuario sobre su rol, igual que la matriz de permisos.
 */
export function seccionesUsuario(delRol: string[], efectivos: string[]) {
  const grupos = [...new Set(MODULOS.map((m) => m.grupo))].filter((g) => MODULOS.some((m) => m.grupo === g && permisoHabilitado(`${m.codigo}.ver`)));
  return grupos.map((g) => {
    const codigos = MODULOS.filter((m) => m.grupo === g).flatMap((m) => m.acciones.map((a) => `${m.codigo}.${a}`)).filter(permisoHabilitado);
    return { grupo: g, habilitada: codigos.some((c) => efectivos.includes(c)), enRol: codigos.some((c) => delRol.includes(c)), cantidad: codigos.filter((c) => efectivos.includes(c)).length };
  }).sort((a, b) => ORDEN_MODULOS.indexOf(a.grupo) - ORDEN_MODULOS.indexOf(b.grupo));
}

export async function guardarSeccionesUsuario(usuarioId: number, habilitadas: string[], actorId: number) {
  const u = await prisma.usuario.findUnique({ where: { id: usuarioId }, include: { rol: { include: { permisos: { include: { permiso: true } } } }, permisosPropios: { include: { permiso: true } } } });
  if (!u) throw new Error("Usuario inexistente");
  const delRol = u.rol.permisos.map((p) => p.permiso.codigo);
  const efectivos = new Set(permisosEfectivos(u.rol.codigo, delRol, u.permisosPropios.map((p) => ({ codigo: p.permiso.codigo, tipo: p.tipo }))));
  for (const s of seccionesUsuario(delRol, [...efectivos])) {
    const modulos = MODULOS.filter((m) => m.grupo === s.grupo);
    const codigos = modulos.flatMap((m) => m.acciones.map((a) => `${m.codigo}.${a}`));
    const quiere = habilitadas.includes(s.grupo);
    if (!quiere) codigos.forEach((c) => efectivos.delete(c));
    else if (!s.habilitada) {
      const delRolSeccion = codigos.filter((c) => delRol.includes(c));
      (delRolSeccion.length ? delRolSeccion : modulos.filter((m) => (m.acciones as string[]).includes("ver")).map((m) => `${m.codigo}.ver`)).forEach((c) => efectivos.add(c));
    }
  }
  return guardarPermisosUsuario(usuarioId, [...efectivos].filter(permisoHabilitado), actorId);
}

/**
 * FB-319: cajas y bancos que ve el usuario. «todas» (o ninguna tildada) = ve todas, como hasta ahora; si no, solo las
 * elegidas. El Administrador ve siempre todas.
 */
export async function guardarCuentasUsuario(id: number, todas: boolean, cuentaIds: number[], actorId: number) {
  const u = await prisma.usuario.findUnique({ where: { id }, include: { rol: true } });
  if (!u) throw new Error("Usuario inexistente");
  if (u.rol.codigo === "ADMINISTRADOR") throw new Error("El Administrador ve siempre todas las cajas y bancos");
  const validas = todas ? [] : (await prisma.cuentaTesoreria.findMany({ where: { id: { in: cuentaIds } }, select: { id: true } })).map((c) => c.id).sort((a, b) => a - b);
  if (!todas && !validas.length) throw new Error("Elegí al menos una caja o banco, o marcá «Todas»");
  await prisma.usuario.update({ where: { id }, data: { cuentasTesoreria: validas } });
  await auditar({ usuarioId: actorId, operacion: "EDITAR", modulo: "usuarios", registroId: id, antes: { cuentasTesoreria: u.cuentasTesoreria }, despues: { cuentasTesoreria: validas } });
}
