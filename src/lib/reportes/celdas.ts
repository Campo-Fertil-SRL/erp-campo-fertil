// Formato de las celdas de los reportes: sin dependencias del servidor, se usa también en la tabla de pantalla (cliente).
import { fecha, num, pesos, tn } from "../formato";
import type { Celda, Columna } from "./catalogo";

export const esNumerica = (c: Columna) => !!c.tipo && c.tipo !== "texto" && c.tipo !== "fecha";

/** Texto de una celda según el tipo de su columna (pantalla y PDF). */
export function textoCelda(v: Celda, c: Columna): string {
  if (v === null || v === undefined || v === "") return "—";
  if (v instanceof Date) return fecha(v);
  if (typeof v === "string") return v;
  switch (c.tipo) {
    case "pesos": return pesos(v);
    case "toneladas": return tn(v);
    case "porcentaje": return `${num(v)} %`;
    default: return num(v);
  }
}
