// FB-359: archivos para el banco (Cresium, «pago en lotes»): uno con lo que cobra cada empleado por recibo
// (neto del recibo menos los adelantos del mes; incluye a los choferes) y otro con el Plus del mes.
// Formato de la plantilla de Cresium: CBU/CVU/Alias, Monto «150.000,50», Motivo, Emails, Fecha de envío, Referencia, Nota interna.
import { partesEnPesos } from "./redondeo";
import Decimal from "decimal.js";
import { crearXlsx, type ValorCelda } from "../xlsx";
import { etiquetaLiquidacion, periodoLargo } from "./tipos";

export type TipoArchivoBanco = "recibo" | "plus";
export const TIPOS_ARCHIVO_BANCO: Record<TipoArchivoBanco, string> = { recibo: "Recibo", plus: "Plus" };

export const COLUMNAS_CRESIUM = ["CBU / CVU / Alias (obligatorio)", "Monto (obligatorio)", "Motivo", "Emails del destinatario", "Fecha de envío", "Referencia", "Nota interna"];

/** 150000.5 → «150.000,50» (como lo pide la plantilla de Cresium). */
export function montoCresium(v: Decimal.Value) {
  const [ent, dec] = new Decimal(v).toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
}

type Linea = { neto: Decimal.Value | { toString(): string }; plus: Decimal.Value | { toString(): string }; ajustePlus?: Decimal.Value | { toString(): string } | null; soloBanco: boolean; empleado: { nombre: string; legajo: string | null; cbu: string | null } };
/** FB-419: si viene `pendiente`, el archivo del mes lleva lo que falta pagar del recibo / del Plus (no el total). */
type Fila = { l: Linea; adelantos: Decimal; pendiente?: { recibo: Decimal; plus: Decimal } };

/** Importe de cada empleado según el archivo: recibo = neto − adelantos (choferes incluidos); plus = Plus (sin choferes). */
export function importeArchivo(f: Fila, tipo: TipoArchivoBanco) {
  // FB-383: en pesos enteros (sin centavos)
  if (f.pendiente) return Decimal.max(0, tipo === "plus" ? f.pendiente.plus : f.pendiente.recibo).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  // FB-375: con el ajuste; FB-480: lo que falta del total redondeado (recibo + Plus) después del recibo
  if (tipo === "plus") return f.l.soloBanco ? new Decimal(0) : Decimal.max(0, partesEnPesos(Decimal.max(0, new Decimal(f.l.neto.toString()).sub(f.adelantos)), new Decimal(f.l.plus.toString()).add(f.l.ajustePlus?.toString() ?? 0)).plus);
  return Decimal.max(0, new Decimal(f.l.neto.toString()).sub(f.adelantos)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

/** Renglones del archivo y los empleados que quedan afuera por no tener CBU en su ficha. */
export function armarArchivoBanco(filas: Fila[], periodo: Periodo, tipo: TipoArchivoBanco) {
  return renglonesBanco(filas.map((f) => ({ empleado: f.l.empleado, importe: importeArchivo(f, tipo) })), periodo, tipo);
}

/** El mes (AAAA-MM) o la liquidación con su tipo (FB-456: «DIC26 SAC»). */
type Periodo = string | { periodo: string; tipo?: string | null };
type Empleado = { nombre: string; legajo: string | null; cbu: string | null };
function renglonesBanco(lista: { empleado: Empleado; importe: Decimal }[], periodo: Periodo, tipo: TipoArchivoBanco) {
  // FB-483: en el archivo del Plus, Referencia = el nombre del mes («Noviembre 2026»; el SAC: «SAC Diciembre 2026»);
  // el del recibo sigue con «Recibo NOV26». Nota interna (los dos) = solo el nombre
  const per = typeof periodo === "string" ? { periodo, tipo: null } : periodo;
  const largo = periodoLargo(per.periodo);
  const ref = tipo === "plus" ? `${per.tipo === "SAC" ? "SAC " : per.tipo === "FINAL" ? "LF " : ""}${largo.charAt(0).toUpperCase()}${largo.slice(1)}` : `${TIPOS_ARCHIVO_BANCO[tipo]} ${etiquetaLiquidacion(per)}`;
  const renglones: ValorCelda[][] = [];
  const sinCbu: string[] = [];
  let total = new Decimal(0);
  for (const { empleado, importe: imp } of lista) {
    if (imp.lte(0)) continue;
    if (!empleado.cbu) { sinCbu.push(empleado.nombre); continue; }
    total = total.add(imp);
    renglones.push([empleado.cbu, montoCresium(imp), /* FB-382: el Plus (L2) va como «Varios» */ tipo === "plus" ? "Varios" : "Haberes", "", "", ref, empleado.nombre]);
  }
  return { renglones, sinCbu, total };
}

/** FB-419: el archivo de un pago registrado: lo que se pagó a cada uno sobre el recibo o sobre el Plus (lo que dijo el pago). */
export function armarArchivoPago(items: { importe: { toString(): string }; concepto: string | null; empleado: Empleado }[], periodo: Periodo, tipo: TipoArchivoBanco) {
  const concepto = tipo === "plus" ? "PLUS" : "RECIBO";
  const porEmp = new Map<string, { empleado: Empleado; importe: Decimal }>();
  for (const i of items.filter((x) => x.concepto === concepto)) {
    const k = `${i.empleado.cbu ?? ""}|${i.empleado.nombre}`;
    const a = porEmp.get(k);
    porEmp.set(k, { empleado: i.empleado, importe: (a?.importe ?? new Decimal(0)).add(i.importe.toString()) });
  }
  return renglonesBanco([...porEmp.values()], periodo, tipo);
}

export function xlsxCresium(renglones: ValorCelda[][]) {
  return crearXlsx([{ nombre: "Sheet1", filas: [COLUMNAS_CRESIUM, ...renglones], anchos: [36, 24, 17, 28, 19, 17, 30] }]);
}
