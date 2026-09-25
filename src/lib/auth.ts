import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { validarToken, tienePermiso, type UsuarioSesion } from "./auth-core";

export const COOKIE_SESION = "erp_sesion";

export const obtenerUsuario = cache(async (): Promise<UsuarioSesion | null> => {
  const store = await cookies();
  return validarToken(store.get(COOKIE_SESION)?.value);
});

/** Para páginas: redirige al login si no hay sesión. */
export async function requerirUsuario(): Promise<UsuarioSesion> {
  const u = await obtenerUsuario();
  if (!u) redirect("/login");
  return u;
}

export class ErrorPermiso extends Error {
  constructor(permiso: string | string[]) {
    super(`No tenés permiso para realizar esta acción (${Array.isArray(permiso) ? permiso.join(" / ") : permiso}).`);
  }
}

/** Para páginas: exige el permiso o muestra "sin acceso". */
export async function requerirPermisoPagina(permiso: string | string[]): Promise<UsuarioSesion> {
  const u = await requerirUsuario();
  if (!tienePermiso(u, permiso)) redirect("/sin-acceso");
  return u;
}

/** Para server actions y route handlers: lanza ErrorPermiso. */
export async function requerirPermiso(permiso: string | string[]): Promise<UsuarioSesion> {
  const u = await obtenerUsuario();
  if (!u) throw new ErrorPermiso("sesión");
  if (!tienePermiso(u, permiso)) throw new ErrorPermiso(permiso);
  return u;
}

export { tienePermiso };
