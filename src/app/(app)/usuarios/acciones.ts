"use server";
import { redirect } from "next/navigation";
import { requerirPermiso } from "@/lib/auth";
import { crearUsuario, actualizarUsuario } from "@/lib/usuarios";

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
