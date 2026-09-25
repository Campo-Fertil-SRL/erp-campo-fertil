"use server";
import { redirect } from "next/navigation";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { auditar } from "@/lib/auditoria";
import { guardarPermisosRol } from "@/lib/usuarios";

export async function guardarPermisos(rolId: number, f: FormData) {
  const u = await requerirPermiso("roles.configurar");
  await guardarPermisosRol(rolId, f.getAll("permiso").map(String), u.id);
  redirect(`/roles/${rolId}?ok=1`);
}

export async function crearRol(_p: { error?: string } | undefined, f: FormData) {
  const u = await requerirPermiso("roles.crear");
  const nombre = String(f.get("nombre") ?? "").trim();
  if (nombre.length < 3) return { error: "Nombre demasiado corto" };
  const codigo = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (await prisma.rol.findUnique({ where: { codigo } })) return { error: "Ya existe un rol con ese nombre" };
  const rol = await prisma.rol.create({ data: { codigo, nombre, descripcion: String(f.get("descripcion") ?? "") || null } });
  await auditar({ usuarioId: u.id, operacion: "CREAR", modulo: "roles", registroId: rol.id, despues: rol });
  redirect(`/roles/${rol.id}`);
}
