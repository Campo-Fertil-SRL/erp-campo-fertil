// FB-480: redondeo de lo que se paga de sueldo (sin base de datos: lo usan los cálculos y el archivo del banco).
import Decimal from "decimal.js";

/**
 * FB-480: el recibo y el Plus a pagar, en pesos enteros, redondeando el total una sola vez: el recibo se redondea y el
 * Plus es lo que falta para el total redondeado (ej. 1.069.161,37 + 1.099.254,32 = 2.168.415,69 → 2.168.416:
 * recibo 1.069.161 y Plus 1.099.255).
 */
export function partesEnPesos(recibo: Decimal.Value, plus: Decimal.Value) {
  const r = new Decimal(recibo), p = new Decimal(plus);
  const total = r.add(p).toDecimalPlaces(0, Decimal.ROUND_HALF_UP), enteroR = r.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return { recibo: enteroR, plus: total.sub(enteroR), total };
}
