// Reglas puras de compras: estados de la orden, transiciones y totales (sin base de datos).
import { Decimal } from "decimal.js";

export const ESTADOS_OC = {
  BORRADOR: { nombre: "Borrador", color: "gray" },
  SOLICITADA: { nombre: "Solicitada", color: "amber" },
  APROBADA: { nombre: "Aprobada", color: "blue" },
  EMITIDA: { nombre: "Emitida", color: "purple" },
  PARCIAL: { nombre: "Parcialmente recibida", color: "orange" },
  RECIBIDA: { nombre: "Recibida", color: "green" },
  CANCELADA: { nombre: "Cancelada", color: "red" },
} as const;
export type EstadoOC = keyof typeof ESTADOS_OC;
export const infoEstadoOC = (e: string) => ESTADOS_OC[e as EstadoOC] ?? { nombre: e, color: "gray" };

/** Estados en los que lo pedido todavía no llegó (cuenta como "pedido" para reposición). */
export const ESTADOS_PENDIENTES: EstadoOC[] = ["SOLICITADA", "APROBADA", "EMITIDA", "PARCIAL"];
/** Estados en los que se puede registrar una recepción. */
export const ESTADOS_RECIBIBLES: EstadoOC[] = ["EMITIDA", "PARCIAL"];

/**
 * Transiciones manuales permitidas (PARCIAL y RECIBIDA las genera la recepción).
 * PARCIAL → RECIBIDA es "cerrar la orden con lo recibido" (se cancela el saldo pendiente).
 */
export const TRANSICIONES_OC: Record<EstadoOC, EstadoOC[]> = {
  BORRADOR: ["SOLICITADA", "CANCELADA"],
  SOLICITADA: ["APROBADA", "BORRADOR", "CANCELADA"],
  APROBADA: ["EMITIDA", "CANCELADA"],
  EMITIDA: ["CANCELADA"],
  PARCIAL: ["RECIBIDA"],
  RECIBIDA: [],
  CANCELADA: [],
};

/** Permiso necesario para cada transición manual. */
export function permisoTransicion(desde: EstadoOC, hacia: EstadoOC): string {
  if (hacia === "SOLICITADA") return "compras.crear";
  if (hacia === "APROBADA" || (desde === "SOLICITADA" && hacia === "BORRADOR")) return "compras.aprobar";
  if (hacia === "CANCELADA") return "compras.anular";
  return "compras.editar"; // emitir, cerrar con lo recibido
}

export const ACCION_TRANSICION: Partial<Record<EstadoOC, string>> = {
  SOLICITADA: "Enviar a aprobación",
  APROBADA: "Aprobar",
  BORRADOR: "Devolver a borrador",
  EMITIDA: "Emitir (enviar al proveedor)",
  RECIBIDA: "Cerrar con lo recibido",
  CANCELADA: "Cancelar orden",
};

export const CENTROS_COSTO = [
  { valor: "TRANSPORTE", etiqueta: "Transporte" },
  { valor: "FLOTA", etiqueta: "Flota / mantenimiento" },
  { valor: "AGRICULTURA", etiqueta: "Agricultura" },
  { valor: "ADMINISTRACION", etiqueta: "Administración" },
];
export const nombreCentroCosto = (v: string | null | undefined) => CENTROS_COSTO.find((c) => c.valor === v)?.etiqueta ?? "—";

export const ALICUOTAS_IVA = ["0", "10.5", "21", "27"];

export const numeroOrden = (n: number) => `OC-${String(n).padStart(5, "0")}`;
export const numeroRecepcion = (n: number) => `REC-${String(n).padStart(5, "0")}`;

export interface LineaTotal { cantidad: Decimal.Value; precioUnitario: Decimal.Value; alicuotaIva: Decimal.Value }

/** Subtotal por línea (redondeado a centavos), IVA por línea y total de la orden. */
export function totalesOrden(lineas: LineaTotal[]) {
  let subtotal = new Decimal(0), iva = new Decimal(0);
  const porLinea = lineas.map((l) => {
    const s = new Decimal(l.cantidad).mul(new Decimal(l.precioUnitario)).toDecimalPlaces(2);
    const i = s.mul(new Decimal(l.alicuotaIva)).div(100).toDecimalPlaces(2);
    subtotal = subtotal.add(s);
    iva = iva.add(i);
    return { subtotal: s, iva: i };
  });
  return { porLinea, subtotal, iva, total: subtotal.add(iva) };
}

/** Estado que corresponde según lo recibido de cada ítem. */
export function estadoPorRecepcion(items: { cantidad: Decimal.Value; cantidadRecibida: Decimal.Value }[]): "PARCIAL" | "RECIBIDA" {
  return items.every((i) => new Decimal(i.cantidadRecibida).gte(new Decimal(i.cantidad))) ? "RECIBIDA" : "PARCIAL";
}

/** Cantidad sugerida para reponer: lo que falta para llegar al mínimo, contando lo ya pedido. */
export function sugerenciaReposicion(stock: Decimal.Value, pedido: Decimal.Value, minimo: Decimal.Value | null): Decimal | null {
  if (minimo === null || minimo === undefined) return null;
  const falta = new Decimal(minimo).sub(new Decimal(stock)).sub(new Decimal(pedido));
  return falta.gt(0) ? falta : null;
}
