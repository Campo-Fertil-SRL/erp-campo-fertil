// FB-482: resumen breve de un pago de sueldos (a quiénes, sobre qué y cuánto), en vez de la lista de todos los empleados.
import Decimal from "decimal.js";

type Item = { sueldoEmpleadoId: number; importe: { toString(): string }; concepto: string | null; nombre: string };
/** Lo que corresponde pagar de cada línea del mes, por recibo y por Plus. */
type Partes = Map<number, { recibo: Decimal.Value; plus: Decimal.Value; chofer?: boolean }>;

const pesosEnteros = (v: Decimal) => `$ ${v.toNumber().toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** `conImporte`: las líneas del mes con algo para pagar (choferes incluidos). */
export function resumenPago(items: Item[], partes: Partes, conImporte: number[]) {
  const porLinea = new Map<number, { nombre: string; recibo: Decimal; plus: Decimal; total: Decimal }>();
  for (const i of items) {
    const x = porLinea.get(i.sueldoEmpleadoId) ?? { nombre: i.nombre, recibo: new Decimal(0), plus: new Decimal(0), total: new Decimal(0) };
    const v = new Decimal(i.importe.toString());
    if (i.concepto === "PLUS") x.plus = x.plus.add(v); else x.recibo = x.recibo.add(v);
    x.total = x.total.add(v);
    porLinea.set(i.sueldoEmpleadoId, x);
  }
  const lineas = [...porLinea.entries()];
  const n = lineas.length;
  const todos = conImporte.every((id) => porLinea.has(id));
  const sinChoferes = !todos && conImporte.every((id) => porLinea.has(id) || partes.get(id)?.chofer) && lineas.every(([id]) => !partes.get(id)?.chofer);
  const quien = n === 1 ? `Pago a ${lineas[0][1].nombre}` : todos ? `Pago a todos los empleados (${n})` : sinChoferes ? `Pago a todos los empleados sin los choferes (${n})` : `Pago a ${n} empleados`;
  const conR = items.some((i) => i.concepto !== "PLUS"), conP = items.some((i) => i.concepto === "PLUS");
  const sobre = conR && conP ? "recibo + Plus" : conP ? "Plus" : "recibo";
  const montoTotal = lineas.every(([id, x]) => { const p = partes.get(id); return !!p && (!conR || x.recibo.eq(p.recibo)) && (!conP || x.plus.eq(p.plus)); });
  const igual = n > 1 && lineas.every(([, x]) => x.total.eq(lineas[0][1].total));
  const cuanto = montoTotal ? "monto total" : igual ? `importe igual ${pesosEnteros(lineas[0][1].total)} a cada uno` : "montos distintos";
  return `${quien} · ${sobre} · ${cuanto}`;
}
