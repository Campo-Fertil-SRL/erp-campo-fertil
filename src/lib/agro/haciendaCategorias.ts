// FB-239/240: cantidades del parte de hacienda y categorías de animales (sin base de datos: se usa también en el celular).
export const CANTIDADES = ["nacidos", "muertos", "enfermos", "faltantes", "vacunados", "movidos"] as const;
export type Cantidad = (typeof CANTIDADES)[number];
/** FB-240/248: estas se cargan por categoría de animal (el total es la suma). Los nacidos, solo ternero o ternera;
 *  «faltantes» quedó solo para los partes viejos (ya no se pregunta). */
export const CON_CATEGORIA = ["nacidos", "muertos", "enfermos", "faltantes", "vacunados", "movidos"] as const;
export const CATEGORIAS_NACIDOS = ["TERNERO", "TERNERA"] as const;
export const CATEGORIAS_HACIENDA = ["VACA", "TORO", "TERNERO", "TERNERA", "NOVILLO", "NOVILLITO", "VAQUILLITA", "VAQUILLA", "TORITO TEJ"] as const;
export type Detalle = Partial<Record<(typeof CON_CATEGORIA)[number], Partial<Record<(typeof CATEGORIAS_HACIENDA)[number], number>>>>;
/** Nombre del campo del formulario de una categoría (ej. «muertos__TORITO TEJ»). */
export const campoCategoria = (k: string, c: string) => `${k}__${c}`;


/** Texto corto del detalle de una cantidad: «2 vaca · 1 ternero». */
export function textoDetalle(detalle: unknown, k: (typeof CON_CATEGORIA)[number]) {
  const d = (detalle as Detalle | null)?.[k];
  return d ? CATEGORIAS_HACIENDA.filter((c) => d[c]).map((c) => `${d[c]} ${c.toLowerCase()}`).join(" · ") : "";
}
