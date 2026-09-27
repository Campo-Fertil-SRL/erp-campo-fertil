"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requerirUsuario, COOKIE_SESION } from "@/lib/auth";
import { cambiarPasswordPropia, cerrarOtrasSesiones } from "@/lib/auth-core";

export type EstadoCuenta = { ok?: boolean; mensaje?: string; errores?: Record<string, string> } | undefined;
const g = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function cambiarClaveAccion(_p: EstadoCuenta, f: FormData): Promise<EstadoCuenta> {
  const u = await requerirUsuario();
  const token = (await cookies()).get(COOKIE_SESION)?.value;
  const r = await cambiarPasswordPropia(u.id, token, g(f, "actual"), g(f, "nueva"), g(f, "repetida"));
  if (!r.ok) return { errores: r.errores, mensaje: Object.values(r.errores)[0] };
  revalidatePath("/mi-cuenta");
  return { ok: true, mensaje: "Contraseña cambiada. Se cerraron las sesiones abiertas en otros dispositivos." };
}

export async function cerrarOtrasSesionesAccion() {
  const u = await requerirUsuario();
  await cerrarOtrasSesiones(u.id, (await cookies()).get(COOKIE_SESION)?.value);
  revalidatePath("/mi-cuenta");
}
