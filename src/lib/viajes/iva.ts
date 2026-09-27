// Montos netos y con IVA de los viajes (FB-028). Las tarifas y la facturación del viaje se cargan NETAS (sin IVA):
// la comisión del chofer se calcula sobre el neto; al cliente y al fletero se les muestra también el total con IVA.
import { Decimal } from "decimal.js";

/** Condiciones fiscales que no facturan IVA (el fletero no lo suma a su factura). */
const SIN_IVA = ["MONOTRIBUTO", "EXENTO", "NO_RESPONSABLE", "CONSUMIDOR_FINAL"];

export function conIva(neto: Decimal.Value | { toString(): string } | null | undefined, alicuota: number) {
  const n = new Decimal(neto == null ? 0 : neto.toString());
  const iva = n.mul(alicuota).div(100).toDecimalPlaces(2);
  return { neto: n, alicuota, iva, total: n.add(iva) };
}

/** Alícuota que corresponde al fletero según su condición fiscal (sin dato: la de fletes). */
export const alicuotaFletero = (condicionFiscal: string | null | undefined, ivaFletes: number) => (condicionFiscal && SIN_IVA.includes(condicionFiscal) ? 0 : ivaFletes);
