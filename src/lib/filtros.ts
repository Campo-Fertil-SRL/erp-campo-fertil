import { prisma } from "./db";

/**
 * FB-206: filtros que cada usuario elige ver en cada pantalla (se agregan o quitan desde «Filtros»). Se guarda solo
 * la lista de claves; si el usuario nunca la cambió, se usan los de la pantalla por defecto.
 */
const clave = (pantalla: string) => `filtros:${pantalla}`.slice(0, 120);

export async function filtrosElegidos(usuarioId: number, pantalla: string, disponibles: string[], porDefecto: string[]): Promise<string[]> {
  const p = await prisma.preferenciaUsuario.findUnique({ where: { usuarioId_clave: { usuarioId, clave: clave(pantalla) } } });
  if (Array.isArray(p?.valor)) return (p.valor as unknown[]).filter((x): x is string => typeof x === "string" && disponibles.includes(x));
  return porDefecto.filter((d) => disponibles.includes(d));
}

/** Guarda los filtros elegidos; `null` vuelve a los de la pantalla por defecto. */
export async function guardarFiltrosElegidos(usuarioId: number, pantalla: string, claves: string[] | null) {
  const where = { usuarioId_clave: { usuarioId, clave: clave(pantalla) } };
  if (claves === null) { await prisma.preferenciaUsuario.deleteMany({ where: { usuarioId, clave: clave(pantalla) } }); return; }
  const valor = [...new Set(claves.filter((c) => typeof c === "string" && c.length <= 80))].slice(0, 100);
  await prisma.preferenciaUsuario.upsert({ where, update: { valor }, create: { usuarioId, clave: clave(pantalla), valor } });
}
