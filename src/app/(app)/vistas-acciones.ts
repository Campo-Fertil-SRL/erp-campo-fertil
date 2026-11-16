"use server";
import { requerirUsuario } from "@/lib/auth";
import { eliminarVista, fijarPreferida, guardarVista } from "@/lib/vistas";
import { guardarFiltrosElegidos } from "@/lib/filtros";

type Resultado = { ok: true; id?: number } | { ok: false; error: string };
const intentar = async (f: () => Promise<number | void>): Promise<Resultado> => {
  try { const id = await f(); return { ok: true, ...(typeof id === "number" ? { id } : {}) }; } catch (e) { return { ok: false, error: (e as Error).message }; }
};

/** FB-046: acciones de las vistas guardadas (cualquier usuario logueado gestiona las suyas). */
export async function guardarVistaAccion(p: { id?: number | null; pantalla: string; nombre: string; config: unknown; compartida: boolean; preferida: boolean }) {
  const u = await requerirUsuario();
  return intentar(() => guardarVista(u, p));
}
export async function eliminarVistaAccion(id: number) {
  const u = await requerirUsuario();
  return intentar(() => eliminarVista(u, id));
}
export async function preferidaAccion(pantalla: string, vistaId: number | null) {
  const u = await requerirUsuario();
  return intentar(() => fijarPreferida(u, pantalla, vistaId));
}

/** FB-206: qué filtros ve el usuario en una pantalla (null = los de siempre). */
export async function guardarFiltrosAccion(pantalla: string, claves: string[] | null) {
  const u = await requerirUsuario();
  return intentar(() => guardarFiltrosElegidos(u.id, pantalla, claves));
}
