// Categorías de gastos de flota (FB-150): configurables por el usuario. Cada una dice a qué línea del estado de
// resultados de camiones va. Los gastos guardan el código (gastos_flota.categoria) y la referencia (categoria_id).
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";

export const LINEAS_GASTO: [string, string][] = [
  ["peajes", "Peajes"],
  ["leyesSociales", "Leyes sociales"],
  ["gastosFijos", "Gastos fijos (seguro, patente, rastreo)"],
  ["revisionTecnica", "Revisión técnica"],
  ["otros", "Otros gastos"],
];
const LINEAS_VALIDAS = new Set(LINEAS_GASTO.map(([k]) => k));

export async function categoriasGastoFlota(db: Tx | typeof prisma = prisma, soloActivas = true) {
  return db.categoriaGastoFlota.findMany({ where: soloActivas ? { activo: true } : {}, orderBy: [{ orden: "asc" }, { nombre: "asc" }] });
}

/** Código → línea del resultado, para los cálculos. */
export async function lineasPorCategoria(db: Tx | typeof prisma = prisma): Promise<Map<string, string>> {
  return new Map((await categoriasGastoFlota(db, false)).map((c) => [c.codigo, c.linea]));
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Código único a partir del nombre («Peaje ruta 14» → «PEAJE_RUTA_14»). */
export async function codigoDesdeNombre(nombre: string, db: Tx | typeof prisma = prisma): Promise<string> {
  const base = norm(nombre).slice(0, 40) || "CATEGORIA";
  let codigo = base;
  for (let i = 2; await db.categoriaGastoFlota.findUnique({ where: { codigo } }); i++) codigo = `${base}_${i}`;
  return codigo;
}

export function validarCategoria(nombre: string, linea: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!nombre.trim()) e.nombre = "Obligatorio";
  else if (nombre.trim().length > 60) e.nombre = "Hasta 60 caracteres";
  if (!LINEAS_VALIDAS.has(linea)) e.linea = "Elegí a qué línea del resultado va";
  return e;
}

/** Alta rápida (desde el nuevo gasto): nombre + línea. Si ya existe con ese nombre, la devuelve (reactivándola). */
export async function crearCategoriaGasto(nombre: string, linea: string, usuarioId: number) {
  const e = validarCategoria(nombre, linea);
  if (Object.keys(e).length) return { ok: false as const, errores: e };
  const n = nombre.trim();
  const existente = await prisma.categoriaGastoFlota.findFirst({ where: { nombre: { equals: n, mode: "insensitive" } } });
  if (existente) {
    if (!existente.activo) await prisma.categoriaGastoFlota.update({ where: { id: existente.id }, data: { activo: true } });
    return { ok: true as const, categoria: { ...existente, activo: true } };
  }
  const c = await prisma.categoriaGastoFlota.create({ data: { nombre: n, linea, codigo: await codigoDesdeNombre(n) } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "categorias-gasto-flota", registroId: c.id, despues: c });
  return { ok: true as const, categoria: c };
}
