// FB-320: constantes y tipos de lotes de stock que se usan también en el navegador (sin base de datos).
/** En los formularios: "" = no elegido; SIN_LOTE = el saldo sin lote. */
export const SIN_LOTE = "__SIN_LOTE__";
export interface LoteStock { lote: string; vencimiento: string | null; cantidad: string }
/** Lotes con stock por «articuloId-depositoId». */
export type LotesPorArticulo = Record<string, LoteStock[]>;
export const nombreLote = (l: string | null | undefined) => (l ? `Lote ${l}` : "Sin lote");
