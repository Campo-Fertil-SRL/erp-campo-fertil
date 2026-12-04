// FB-308: constantes y tipos de la importación de insumos (sin base de datos: se usan también en pantalla).
export const CATEGORIAS_INSUMO: Record<string, string> = { SEMILLA: "Semilla", FERTILIZANTE: "Fertilizante", HERBICIDA: "Herbicida", FUNGICIDA: "Fungicida", INSECTICIDA: "Insecticida", INOCULANTE: "Inoculante", COADYUVANTE: "Coadyuvante", OTRO: "Otro" };
export const UNIDADES_INSUMO: Record<string, string> = { KG: "kg", L: "litros", BOLSA: "bolsa", UNIDAD: "unidad", TN: "toneladas" };

/** FB-325: un lote de un insumo en un depósito, tal como viene en el inventario ("" = sin lote). Costo en la moneda del insumo. */
export interface LoteInsumo { lote: string; cantidad: string; costo: string | null; vencimiento: string | null }

export interface FilaInsumo {
  n: number; codigo: string | null; nombre: string; categoria: string | null; unidad: string | null; unidadDeducida: boolean;
  precioCosto: string | null; precioVenta: string | null; moneda: "ARS" | "USD"; stockMinimo: string | null; observaciones: string | null;
  /** FB-325: con la columna Lote, cada depósito trae sus lotes (la cantidad es la suma) */
  cantidades: { deposito: string; cantidad: string; lotes?: LoteInsumo[] }[];
  existente: { id: number; nombre: string } | null; errores: string[]; avisos: string[];
}
export interface PreviaInsumos { columnas: { titulo: string; uso: string }[]; depositos: { nombre: string; nuevo: boolean }[]; filas: FilaInsumo[]; resumen: string[] }

export interface ResultadoInsumos { creados: number; actualizados: number; depositos: number; movimientos: number }
