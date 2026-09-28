// Vistas guardadas de los listados (FB-046): columnas visibles y su orden, orden de las filas y filtros.
// Cada usuario guarda las suyas; quien tiene configuracion.configurar puede compartirlas con todos.
import { redirect } from "next/navigation";
import { prisma } from "./db";
import { auditar } from "./auditoria";
import { tienePermiso, type UsuarioSesion } from "./auth-core";

export interface ConfigVista { columnas: string[]; orden: { col: string; dir: "asc" | "desc" } | null; filtros: Record<string, string> }
export interface VistaDTO { id: number; nombre: string; config: ConfigVista; compartida: boolean; propia: boolean }

/** Parámetros de la dirección que no son filtros (no se guardan en la vista). */
const NO_FILTROS = new Set(["vista", "pagina", "ok", "error"]);
export const PERMISO_COMPARTIR = "configuracion.configurar";

export function filtrosDe(sp: Record<string, string | string[] | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && !NO_FILTROS.has(e[0])));
}

export function configValida(x: unknown): ConfigVista | null {
  if (!x || typeof x !== "object") return null;
  const c = x as Record<string, unknown>;
  if (!Array.isArray(c.columnas) || !c.columnas.every((k) => typeof k === "string") || c.columnas.length > 100) return null;
  const o = c.orden as Record<string, unknown> | null | undefined;
  const orden = o && typeof o.col === "string" && (o.dir === "asc" || o.dir === "desc") ? { col: o.col, dir: o.dir as "asc" | "desc" } : null;
  const filtros = c.filtros && typeof c.filtros === "object" ? Object.fromEntries(Object.entries(c.filtros as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= 200 && !NO_FILTROS.has(e[0])).slice(0, 30)) : {};
  return { columnas: c.columnas as string[], orden, filtros };
}

/**
 * Vistas de una pantalla para el usuario (las suyas y las compartidas) y la activa. Si entra sin ningún filtro y tiene
 * una vista preferida, se redirige a ella (con sus filtros) — así cada usuario abre la pantalla como la dejó.
 */
export async function vistasPantalla(u: UsuarioSesion, pantalla: string, sp: Record<string, string | string[] | undefined>, ruta: string, fijos: Record<string, string> = {}) {
  const [filas, pref] = await Promise.all([
    prisma.vista.findMany({ where: { pantalla, OR: [{ usuarioId: u.id }, { compartida: true }] }, orderBy: [{ compartida: "asc" }, { nombre: "asc" }] }),
    prisma.vistaPreferida.findUnique({ where: { usuarioId_pantalla: { usuarioId: u.id, pantalla } } }),
  ]);
  const vistas: VistaDTO[] = filas.flatMap((v) => { const c = configValida(v.config); return c ? [{ id: v.id, nombre: v.nombre, config: c, compartida: v.compartida, propia: v.usuarioId === u.id }] : []; });
  const pedida = typeof sp.vista === "string" ? Number(sp.vista) : null;
  // Parámetros fijos de la pantalla (ej. la solapa de Flota) no cuentan como filtros elegidos
  const sinParametros = Object.keys(filtrosDe(sp)).filter((k) => !(k in fijos)).length === 0 && !("vista" in sp);
  if (sinParametros && pref && vistas.some((v) => v.id === pref.vistaId)) {
    const v = vistas.find((x) => x.id === pref.vistaId)!;
    redirect(`${ruta}?${new URLSearchParams({ ...v.config.filtros, ...fijos, vista: String(v.id) })}`);
  }
  const activa = vistas.find((v) => v.id === pedida) ?? null;
  return { pantalla, vistas, activa: activa?.id ?? null, preferida: pref?.vistaId ?? null, filtros: filtrosDe(sp), puedeCompartir: tienePermiso(u, PERMISO_COMPARTIR) };
}
export type DatosVistas = Awaited<ReturnType<typeof vistasPantalla>>;

export async function guardarVista(u: UsuarioSesion, p: { id?: number | null; pantalla: string; nombre: string; config: unknown; compartida: boolean; preferida: boolean }) {
  const nombre = p.nombre.trim().slice(0, 60);
  if (!nombre) throw new Error("Poné un nombre a la vista");
  if (!/^[a-z0-9:_-]{1,60}$/i.test(p.pantalla)) throw new Error("Pantalla inválida");
  const config = configValida(p.config);
  if (!config) throw new Error("Configuración inválida");
  if (p.compartida && !tienePermiso(u, PERMISO_COMPARTIR)) throw new Error("No tenés permiso para compartir vistas");
  return prisma.$transaction(async (tx) => {
    let id: number;
    if (p.id) {
      const v = await tx.vista.findUnique({ where: { id: p.id } });
      if (!v || v.pantalla !== p.pantalla) throw new Error("La vista no existe");
      if (v.usuarioId !== u.id && !(v.compartida && tienePermiso(u, PERMISO_COMPARTIR))) throw new Error("Solo quien la creó puede cambiarla");
      const choca = await tx.vista.findFirst({ where: { usuarioId: v.usuarioId, pantalla: p.pantalla, nombre, id: { not: v.id } } });
      if (choca) throw new Error(`Ya hay una vista llamada «${nombre}»`);
      await tx.vista.update({ where: { id: v.id }, data: { nombre, config: config as object, compartida: p.compartida } });
      id = v.id;
    } else {
      if (await tx.vista.findFirst({ where: { usuarioId: u.id, pantalla: p.pantalla, nombre } })) throw new Error(`Ya tenés una vista llamada «${nombre}»: elegí otro nombre o actualizala`);
      if ((await tx.vista.count({ where: { usuarioId: u.id, pantalla: p.pantalla } })) >= 30) throw new Error("Máximo 30 vistas por pantalla");
      id = (await tx.vista.create({ data: { usuarioId: u.id, pantalla: p.pantalla, nombre, config: config as object, compartida: p.compartida } })).id;
    }
    if (p.preferida) await tx.vistaPreferida.upsert({ where: { usuarioId_pantalla: { usuarioId: u.id, pantalla: p.pantalla } }, update: { vistaId: id }, create: { usuarioId: u.id, pantalla: p.pantalla, vistaId: id } });
    if (p.compartida) await auditar({ usuarioId: u.id, operacion: p.id ? "EDITAR" : "CREAR", modulo: "vistas", registroId: id, despues: { pantalla: p.pantalla, nombre, compartida: true } }, tx);
    return id;
  });
}

export async function eliminarVista(u: UsuarioSesion, id: number) {
  const v = await prisma.vista.findUnique({ where: { id } });
  if (!v) return;
  if (v.usuarioId !== u.id && !(v.compartida && tienePermiso(u, PERMISO_COMPARTIR))) throw new Error("Solo quien la creó puede eliminarla");
  await prisma.vista.delete({ where: { id } });
  if (v.compartida) await auditar({ usuarioId: u.id, operacion: "ELIMINAR", modulo: "vistas", registroId: id, antes: { pantalla: v.pantalla, nombre: v.nombre } });
}

/** Vista con la que el usuario abre la pantalla (null = la del sistema). */
export async function fijarPreferida(u: UsuarioSesion, pantalla: string, vistaId: number | null) {
  if (vistaId === null) { await prisma.vistaPreferida.deleteMany({ where: { usuarioId: u.id, pantalla } }); return; }
  const v = await prisma.vista.findFirst({ where: { id: vistaId, pantalla, OR: [{ usuarioId: u.id }, { compartida: true }] } });
  if (!v) throw new Error("La vista no existe");
  await prisma.vistaPreferida.upsert({ where: { usuarioId_pantalla: { usuarioId: u.id, pantalla } }, update: { vistaId }, create: { usuarioId: u.id, pantalla, vistaId } });
}
