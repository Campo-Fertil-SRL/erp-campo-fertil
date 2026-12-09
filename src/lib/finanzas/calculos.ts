// Reglas puras de finanzas (sin base de datos): comprobantes, totales, saldos de cuenta corriente y vencimientos.
import { Decimal } from "decimal.js";

export const TIPOS_COMPROBANTE = {
  FACTURA: { nombre: "Factura", abreviatura: "FA", signo: 1 },
  NOTA_DEBITO: { nombre: "Nota de débito", abreviatura: "ND", signo: 1 },
  NOTA_CREDITO: { nombre: "Nota de crédito", abreviatura: "NC", signo: -1 },
} as const;
export type TipoComprobante = keyof typeof TIPOS_COMPROBANTE;
export const esTipoComprobante = (t: string): t is TipoComprobante => t in TIPOS_COMPROBANTE;
/** Letra X: comprobante interno (ajuste de cuenta corriente, sin valor fiscal). */
export const LETRAS_VENTA = ["A", "B", "C", "X"];
export const LETRAS_COMPRA = ["A", "B", "C", "M", "X"];

export const MEDIOS = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  CHEQUE: "Cheque",
  ECHEQ: "E-cheq",
  TARJETA: "Tarjeta",
  RETENCION: "Retención (certificado)",
  OTRO: "Otro",
} as const;
export type Medio = keyof typeof MEDIOS;
/** Las retenciones cancelan deuda pero no entran ni salen de ninguna caja o banco. */
export const medioMueveFondos = (m: string) => m !== "RETENCION";

export const TIPOS_CUENTA: Record<string, string> = { CAJA: "Caja", BANCO: "Banco", OTRA: "Otra" };
export const TIPOS_MOVIMIENTO_TESORERIA: Record<string, string> = { COBRANZA: "Cobranza", PAGO: "Pago", LIQUIDACION: "Liquidación de chofer", PAGO_CHOFER: "Orden de pago a chofer", TRANSFERENCIA: "Transferencia", GASTO: "Gasto", INGRESO: "Ingreso", ADELANTO: "Adelanto a chofer", GASTO_EQUIPO: "Gasto de equipo", PAGO_SUELDO: "Pago de sueldos", ADELANTO_SUELDO: "Adelanto de sueldo" }; // FB-282, FB-350
export const CATEGORIAS_GASTO_TESORERIA = [
  { valor: "COMISION_BANCARIA", etiqueta: "Comisiones y gastos bancarios" },
  { valor: "IMPUESTO", etiqueta: "Impuestos (débitos y créditos, IIBB…)" },
  { valor: "SUELDO", etiqueta: "Sueldos y cargas (administración; los choferes se pagan con su liquidación)" },
  { valor: "SERVICIO", etiqueta: "Servicios (luz, teléfono, internet)" },
  { valor: "RETIRO", etiqueta: "Retiro de socios" },
  { valor: "OTRO", etiqueta: "Otro" },
];
export const CATEGORIAS_INGRESO_TESORERIA = [
  { valor: "APORTE", etiqueta: "Aporte de socios" },
  { valor: "INTERES", etiqueta: "Intereses / rendimientos" },
  { valor: "PRESTAMO", etiqueta: "Préstamo recibido" },
  { valor: "OTRO", etiqueta: "Otro" },
];

const pad = (n: number, largo: number) => String(n).padStart(largo, "0");
/** "FA A 0001-00000123" */
export function nombreComprobante(c: { tipo: string; letra: string; puntoVenta: number; numero: number }) {
  const t = TIPOS_COMPROBANTE[c.tipo as TipoComprobante];
  return `${t?.abreviatura ?? c.tipo} ${c.letra} ${pad(c.puntoVenta, 4)}-${pad(c.numero, 8)}`;
}
export const numeroRecibo = (n: number) => `RC-${pad(n, 5)}`;
export const numeroOrdenPago = (n: number) => `OP-${pad(n, 5)}`;

/** Letra que corresponde emitir según la condición fiscal del cliente (emisor Responsable Inscripto). */
export function letraSegunCondicion(condicionFiscal: string | null | undefined): "A" | "B" {
  return condicionFiscal === "RI" ? "A" : "B";
}

export interface LineaComprobante { cantidad: Decimal.Value; precioUnitario: Decimal.Value; alicuotaIva: Decimal.Value }

/** Subtotal por línea redondeado a centavos, IVA por línea y total (+ otros impuestos, ej. percepciones). */
export function totalesComprobante(lineas: LineaComprobante[], otrosImpuestos: Decimal.Value = 0) {
  let subtotal = new Decimal(0), iva = new Decimal(0);
  const porLinea = lineas.map((l) => {
    const s = new Decimal(l.cantidad).mul(new Decimal(l.precioUnitario)).toDecimalPlaces(2);
    const i = s.mul(new Decimal(l.alicuotaIva)).div(100).toDecimalPlaces(2);
    subtotal = subtotal.add(s);
    iva = iva.add(i);
    return { subtotal: s, iva: i };
  });
  const otros = new Decimal(otrosImpuestos);
  return { porLinea, subtotal, iva, otros, total: subtotal.add(iva).add(otros) };
}

export interface MovimientoCC { fecha: Date; tipo: string; descripcion: string; debito: Decimal; credito: Decimal; href?: string; id: string }

/**
 * Cuenta corriente en un período: SALDO ANTERIOR + DÉBITOS − CRÉDITOS = SALDO ACTUAL, con saldo acumulado por movimiento.
 * El saldo es a favor de la empresa (lo que el cliente debe) o, para proveedores, lo que la empresa debe.
 */
export function resumenCuentaCorriente(movs: MovimientoCC[], desde: Date | null, hasta: Date | null) {
  const orden = [...movs].sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.id.localeCompare(b.id));
  let anterior = new Decimal(0), debitos = new Decimal(0), creditos = new Decimal(0);
  const enPeriodo: (MovimientoCC & { saldo: Decimal })[] = [];
  for (const m of orden) {
    if (desde && m.fecha < desde) { anterior = anterior.add(m.debito).sub(m.credito); continue; }
    if (hasta && m.fecha > hasta) continue;
    debitos = debitos.add(m.debito);
    creditos = creditos.add(m.credito);
    enPeriodo.push({ ...m, saldo: anterior.add(debitos).sub(creditos) });
  }
  return { anterior, debitos, creditos, actual: anterior.add(debitos).sub(creditos), movimientos: enPeriodo };
}

export type TramoVencimiento = "A_VENCER" | "1_30" | "31_60" | "61_90" | "MAS_90";
export const TRAMOS: Record<TramoVencimiento, string> = { A_VENCER: "A vencer", "1_30": "Vencido 1–30 días", "31_60": "31–60 días", "61_90": "61–90 días", MAS_90: "Más de 90 días" };

/** Tramo de antigüedad de un saldo pendiente según su vencimiento. */
export function tramoVencimiento(vencimiento: Date | null, hoy: Date): TramoVencimiento {
  if (!vencimiento) return "A_VENCER";
  const dias = Math.floor((hoy.getTime() - vencimiento.getTime()) / 86400000);
  if (dias <= 0) return "A_VENCER";
  if (dias <= 30) return "1_30";
  if (dias <= 60) return "31_60";
  if (dias <= 90) return "61_90";
  return "MAS_90";
}

/** Valida los medios de una cobranza/pago (importes positivos, cuenta obligatoria salvo retenciones) y devuelve el total. */
export function totalMedios(medios: { medio: string; importe: string | null; cuentaId: number | null }[]): { ok: true; total: Decimal } | { ok: false; error: string } {
  if (!medios.length) return { ok: false, error: "Indicá al menos un medio de pago" };
  let total = new Decimal(0);
  for (const m of medios) {
    const nombre = MEDIOS[m.medio as Medio];
    if (!nombre) return { ok: false, error: "Medio inválido" };
    if (!m.importe || new Decimal(m.importe).lte(0)) return { ok: false, error: `${nombre}: importe inválido` };
    if (new Decimal(m.importe).decimalPlaces() > 2) return { ok: false, error: `${nombre}: hasta 2 decimales` };
    if (medioMueveFondos(m.medio) && !m.cuentaId) return { ok: false, error: `${nombre}: indicá la caja o banco` };
    total = total.add(new Decimal(m.importe));
  }
  return { ok: true, total };
}
