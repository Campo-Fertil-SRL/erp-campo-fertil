import { Prisma } from "@/generated/prisma/client";
import type { CampoDef, EntidadDef } from "./tipos";

/**
 * FB-206: filtros por cualquier dato de la ficha en los listados genéricos. Cada campo guardado en la tabla se puede
 * agregar como filtro: relación / opción / sí-no → lista; fecha y números → desde / hasta; texto → «contiene».
 * Parámetros: f_<campo> (y f_<campo>_d / f_<campo>_h para los rangos).
 */
const NUMERICOS = ["entero", "decimal", "dinero", "porcentaje"];
const NO_FILTRABLES = ["textoLargo", "escalas"];

function columnasDe(modelo: string): Set<string> {
  const e = (Prisma as unknown as Record<string, Record<string, string> | undefined>)[`${modelo[0].toUpperCase()}${modelo.slice(1)}ScalarFieldEnum`];
  return new Set(Object.values(e ?? {}));
}

export const claveFiltro = (c: CampoDef) => `f_${c.nombre}`;
export const esRango = (c: CampoDef) => c.tipo === "fecha" || (NUMERICOS.includes(c.tipo) && !c.relacion);

export function camposFiltrables(def: EntidadDef): CampoDef[] {
  const cols = columnasDe(def.modelo);
  return def.campos.filter((c) => !NO_FILTRABLES.includes(c.tipo) && cols.has(c.nombre));
}

/** Condiciones de Prisma para los filtros por campo que están visibles. */
export function whereFiltrosCampo(def: EntidadDef, sp: Record<string, string | undefined>, visibles: string[]) {
  const w: Record<string, unknown> = {};
  for (const c of camposFiltrables(def)) {
    const k = claveFiltro(c);
    if (!visibles.includes(k)) continue;
    if (esRango(c)) {
      const conv = (s?: string) => {
        if (!s?.trim()) return null;
        if (c.tipo === "fecha") return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
        const n = Number(s.replace(/\./g, "").replace(",", "."));
        return Number.isFinite(n) ? n : null;
      };
      const [d, h] = [conv(sp[`${k}_d`]), conv(sp[`${k}_h`])];
      if (d !== null || h !== null) w[c.nombre] = { ...(d !== null ? { gte: d } : {}), ...(h !== null ? { lte: h } : {}) };
      continue;
    }
    const v = sp[k]?.trim();
    if (!v) continue;
    if (c.tipo === "relacion") { const n = Number(v); if (Number.isInteger(n)) w[c.nombre] = n; }
    else if (c.tipo === "booleano") w[c.nombre] = v === "si";
    else if (c.tipo === "opcion") w[c.nombre] = v;
    else w[c.nombre] = { contains: v, mode: "insensitive" };
  }
  return w;
}
