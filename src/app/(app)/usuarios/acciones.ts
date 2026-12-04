"use server";
import { redirect } from "next/navigation";
import { requerirPermiso } from "@/lib/auth";
import { crearUsuario, actualizarUsuario, guardarPermisosUsuario, guardarSeccionesUsuario, guardarCuentasUsuario } from "@/lib/usuarios";
import { prisma } from "@/lib/db";

export type EstadoU = { errores?: Record<string, string>; mensaje?: string; valores?: { nombre: string; email: string; rolId: number; activo: boolean } } | undefined;

export async function guardarUsuario(id: number | null, _p: EstadoU, f: FormData): Promise<EstadoU> {
  let actor;
  try {
    actor = await requerirPermiso(id ? "usuarios.editar" : "usuarios.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const nombre = String(f.get("nombre") ?? "");
  const rolId = Number(f.get("rolId"));
  const password = String(f.get("password") ?? "");
  const r = id
    ? await actualizarUsuario(id, { nombre, rolId, activo: f.get("activo") === "on", password: password || undefined }, actor.id)
    : await crearUsuario({ nombre, email: String(f.get("email") ?? ""), rolId, password }, actor.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores: { nombre, email: String(f.get("email") ?? ""), rolId, activo: f.get("activo") === "on" } };
  redirect(`/usuarios?ok=${id ? "editado" : "creado"}`);
}

export async function guardarPermisosUsuarioAccion(id: number, f: FormData) {
  const actor = await requerirPermiso("usuarios.editar");
  let efectivos = f.getAll("permiso").map(String);
  if (f.get("restablecer")) {
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id }, include: { rol: { include: { permisos: { include: { permiso: true } } } } } });
    efectivos = u.rol.permisos.map((p) => p.permiso.codigo);
  }
  let ok = "permisos";
  try {
    await guardarPermisosUsuario(id, efectivos, actor.id);
  } catch (e) {
    ok = `error:${encodeURIComponent((e as Error).message)}`;
  }
  redirect(`/usuarios/${id}?ok=${ok}#permisos`);
}

/** Secciones del ERP habilitadas para el usuario (FB-076). */
export async function guardarSeccionesUsuarioAccion(id: number, f: FormData) {
  const actor = await requerirPermiso("usuarios.editar");
  let ok = "secciones";
  try {
    await guardarSeccionesUsuario(id, f.getAll("seccion").map(String), actor.id);
  } catch (e) {
    ok = `error:${encodeURIComponent((e as Error).message)}`;
  }
  redirect(`/usuarios/${id}?ok=${ok}#secciones`);
}


/** FB-319: cajas y bancos que ve el usuario. */
export async function guardarCuentasUsuarioAccion(id: number, f: FormData) {
  const actor = await requerirPermiso("usuarios.editar");
  let ok = "cajas";
  try {
    await guardarCuentasUsuario(id, f.get("modo") !== "ALGUNAS", f.getAll("cuenta").map(Number).filter((n) => Number.isInteger(n) && n > 0), actor.id);
  } catch (e) {
    ok = `error-cajas:${encodeURIComponent((e as Error).message)}`;
  }
  redirect(`/usuarios/${id}?ok=${ok}#cajas`);
}
