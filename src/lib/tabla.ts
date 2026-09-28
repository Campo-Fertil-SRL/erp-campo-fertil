// Tipos y ayudas de la tabla configurable (FB-046), sin dependencias: se usan en el servidor y en el cliente.
import type { ReactNode } from "react";

export type Orden = { col: string; dir: "asc" | "desc" } | null;
export interface ColumnaTV {
  clave: string;
  titulo: string;
  /** Alineada a la derecha (importes, cantidades). */
  numerica?: boolean;
  /** No se muestra de entrada: se agrega desde «Columnas». */
  oculta?: boolean;
  /** Siempre visible (ej. la columna con el enlace). */
  fija?: boolean;
  clase?: string;
}
/** v: lo que se ve; o: valor para ordenar (número, fecha en ms o texto). */
export interface CeldaTV { v: ReactNode; o: string | number | null }
export interface FilaTV { id: string | number; clase?: string; celdas: Record<string, CeldaTV> }

/** Celda con su valor de orden: si no se indica, se usa el propio valor cuando es texto o número. */
export function cel(v: ReactNode, o?: string | number | Date | null | { toString(): string }): CeldaTV {
  const orden = o === undefined ? (typeof v === "string" || typeof v === "number" ? v : null)
    : o === null ? null : o instanceof Date ? o.getTime() : typeof o === "number" || typeof o === "string" ? o : Number(o.toString());
  return { v, o: typeof orden === "number" && Number.isNaN(orden) ? null : orden };
}

/** Compara dos valores de orden: números y fechas por valor, textos alfabéticamente; los vacíos siempre al final. */
export function comparar(x: string | number | null | undefined, y: string | number | null | undefined, dir: "asc" | "desc") {
  const vx = x === null || x === undefined || x === "", vy = y === null || y === undefined || y === "";
  if (vx || vy) return vx === vy ? 0 : vx ? 1 : -1;
  const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "es", { numeric: true, sensitivity: "base" });
  return dir === "asc" ? r : -r;
}
