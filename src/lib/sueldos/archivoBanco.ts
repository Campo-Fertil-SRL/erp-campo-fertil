// FB-359: archivos para el banco (Cresium, «pago en lotes»): uno con lo que cobra cada empleado por recibo
// (neto del recibo menos los adelantos del mes; incluye a los choferes) y otro con el Plus del mes.
// Formato de la plantilla de Cresium: CBU/CVU/Alias, Monto «150.000,50», Motivo, Emails, Fecha de envío, Referencia, Nota interna.
import Decimal from "decimal.js";
import { crearXlsx, type ValorCelda } from "../xlsx";
import { etiquetaPeriodo } from "./tipos";

export type TipoArchivoBanco = "recibo" | "plus";
export const TIPOS_ARCHIVO_BANCO: Record<TipoArchivoBanco, string> = { recibo: "Recibo", plus: "Plus" };

export const COLUMNAS_CRESIUM = ["CBU / CVU / Alias (obligatorio)", "Monto (obligatorio)", "Motivo", "Emails del destinatario", "Fecha de envío", "Referencia", "Nota interna"];

/** 150000.5 → «150.000,50» (como lo pide la plantilla de Cresium). */
export function montoCresium(v: Decimal.Value) {
  const [ent, dec] = new Decimal(v).toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
}

type Linea = { neto: Decimal.Value | { toString(): string }; plus: Decimal.Value | { toString(): string }; ajustePlus?: Decimal.Value | { toString(): string } | null; montoBanco?: Decimal.Value | { toString(): string } | null; soloBanco: boolean; empleado: { nombre: string; legajo: string | null; cbu: string | null } };
type Fila = { l: Linea; adelantos: Decimal };

/** Importe de cada empleado según el archivo: recibo = neto − adelantos (choferes incluidos); plus = Plus (sin choferes). */
export function importeArchivo(f: Fila, tipo: TipoArchivoBanco) {
  // FB-383: en pesos enteros (sin centavos)
  if (tipo === "plus") return f.l.soloBanco ? new Decimal(0) : new Decimal(f.l.plus.toString()).add(f.l.ajustePlus?.toString() ?? 0).toDecimalPlaces(0, Decimal.ROUND_HALF_UP); // FB-375: con el ajuste
  // FB-390: si se indicó cuánto cargar en el banco (ej. un chofer), va ese importe
  if (f.l.montoBanco !== null && f.l.montoBanco !== undefined) return Decimal.max(0, new Decimal(f.l.montoBanco.toString())).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return Decimal.max(0, new Decimal(f.l.neto.toString()).sub(f.adelantos)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

/** Renglones del archivo y los empleados que quedan afuera por no tener CBU en su ficha. */
export function armarArchivoBanco(filas: Fila[], periodo: string, tipo: TipoArchivoBanco) {
  const ref = `${TIPOS_ARCHIVO_BANCO[tipo]} ${etiquetaPeriodo(periodo)}`;
  const renglones: ValorCelda[][] = [];
  const sinCbu: string[] = [];
  let total = new Decimal(0);
  for (const f of filas) {
    const imp = importeArchivo(f, tipo);
    if (imp.lte(0)) continue;
    if (!f.l.empleado.cbu) { sinCbu.push(f.l.empleado.nombre); continue; }
    total = total.add(imp);
    renglones.push([f.l.empleado.cbu, montoCresium(imp), /* FB-382: el Plus (L2) va como «Varios» */ tipo === "plus" ? "Varios" : "Haberes", "", "", ref, `${f.l.empleado.legajo ? `Leg. ${f.l.empleado.legajo} · ` : ""}${f.l.empleado.nombre}`]);
  }
  return { renglones, sinCbu, total };
}

export function xlsxCresium(renglones: ValorCelda[][]) {
  return crearXlsx([{ nombre: "Sheet1", filas: [COLUMNAS_CRESIUM, ...renglones], anchos: [36, 24, 17, 28, 19, 17, 30] }]);
}
