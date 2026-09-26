// Cálculos puros de agricultura (sin base de datos). Aritmética decimal exacta.
import { Decimal } from "decimal.js";

type Num = Decimal.Value | null | undefined;
const d = (v: Num) => new Decimal(v ?? 0);
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export const METODOS_PRORRATEO = [
  { valor: "DIRECTO", etiqueta: "Directo a una siembra" },
  { valor: "HECTAREAS", etiqueta: "Por hectáreas sembradas" },
  { valor: "PRODUCCION", etiqueta: "Por producción cosechada" },
  { valor: "PORCENTAJE", etiqueta: "Por porcentaje" },
  { valor: "MANUAL", etiqueta: "Importes manuales" },
];

export interface BaseProrrateo {
  siembraId: number;
  hectareas?: Num;
  toneladas?: Num;
  porcentaje?: Num; // método PORCENTAJE
  importe?: Num; // método MANUAL
}

export type Reparto = { siembraId: number; porcentaje: Decimal; importe: Decimal }[];

/**
 * Reparte un importe entre siembras. La suma de los importes es SIEMPRE exactamente el total
 * (la diferencia de redondeo se asigna a la de mayor participación).
 */
export function prorratear(importe: Num, metodo: string, bases: BaseProrrateo[]): Reparto {
  const total = r2(d(importe));
  if (!bases.length) throw new Error("No hay siembras sobre las cuales distribuir el gasto");
  if (metodo === "MANUAL") {
    const suma = bases.reduce((a, b) => a.add(d(b.importe)), new Decimal(0));
    if (!r2(suma).equals(total)) throw new Error(`Los importes manuales suman ${r2(suma).toFixed(2)} y el gasto es ${total.toFixed(2)}`);
    return bases.map((b) => ({ siembraId: b.siembraId, importe: r2(d(b.importe)), porcentaje: total.isZero() ? new Decimal(0) : d(b.importe).div(total).mul(100).toDecimalPlaces(4) }));
  }
  let pesos: Decimal[];
  if (metodo === "DIRECTO") {
    if (bases.length !== 1) throw new Error("Un gasto directo se asigna a una sola siembra");
    pesos = [new Decimal(1)];
  } else if (metodo === "HECTAREAS") pesos = bases.map((b) => d(b.hectareas));
  else if (metodo === "PRODUCCION") pesos = bases.map((b) => d(b.toneladas));
  else if (metodo === "PORCENTAJE") {
    pesos = bases.map((b) => d(b.porcentaje));
    const suma = pesos.reduce((a, p) => a.add(p), new Decimal(0));
    if (!suma.equals(100)) throw new Error(`Los porcentajes suman ${suma.toString()} % (deben sumar 100 %)`);
  } else throw new Error("Método de distribución inválido");
  if (pesos.some((p) => p.isNegative())) throw new Error("Hay valores negativos para distribuir");
  const sumaPesos = pesos.reduce((a, p) => a.add(p), new Decimal(0));
  if (sumaPesos.isZero()) throw new Error(metodo === "PRODUCCION" ? "Todavía no hay producción cosechada para distribuir por producción" : "No hay base para distribuir (suma cero)");
  const reparto = bases.map((b, i) => ({ siembraId: b.siembraId, porcentaje: pesos[i].div(sumaPesos).mul(100).toDecimalPlaces(4), importe: r2(total.mul(pesos[i]).div(sumaPesos)) }));
  const diferencia = total.sub(reparto.reduce((a, x) => a.add(x.importe), new Decimal(0)));
  if (!diferencia.isZero()) {
    const mayor = reparto.reduce((m, x, i) => (pesos[i].greaterThan(pesos[m]) ? i : m), 0);
    reparto[mayor].importe = reparto[mayor].importe.add(diferencia);
  }
  return reparto;
}

/** Rendimiento: kg/ha y t/ha sobre las hectáreas cosechadas (o sembradas si aún no se informaron). */
export function rendimiento(toneladas: Num, hectareas: Num) {
  const ha = d(hectareas);
  if (ha.isZero()) return { kgHa: null as Decimal | null, tnHa: null as Decimal | null };
  const tnHa = d(toneladas).div(ha);
  return { tnHa: tnHa.toDecimalPlaces(3), kgHa: tnHa.mul(1000).toDecimalPlaces(0) };
}

/** Costo promedio ponderado tras un ingreso. */
export function costoPromedio(cantActual: Num, costoActual: Num, cantIngreso: Num, costoIngreso: Num): Decimal {
  const ca = Decimal.max(d(cantActual), 0);
  const total = ca.add(d(cantIngreso));
  if (total.isZero()) return d(costoIngreso);
  return ca.mul(d(costoActual)).add(d(cantIngreso).mul(d(costoIngreso))).div(total).toDecimalPlaces(4);
}

export interface Escala {
  desde: number;
  hasta: number | null;
  porcentaje: number;
}

/** Interpreta escalas escritas como "0-2500: 1", "2500-3500: 1,5", "3500-: 2" (kg/ha → %). */
export function parsearEscalas(texto: string): { escalas: Escala[]; error?: string } {
  const escalas: Escala[] = [];
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lineas.length) return { escalas, error: "Cargá al menos una escala" };
  for (const l of lineas) {
    const m = /^(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)?\s*:\s*(\d+(?:[.,]\d+)?)\s*%?$/.exec(l);
    if (!m) return { escalas, error: `Línea inválida: "${l}" (formato: desde-hasta: porcentaje)` };
    const n = (x: string) => Number(x.replace(",", "."));
    escalas.push({ desde: n(m[1]), hasta: m[2] ? n(m[2]) : null, porcentaje: n(m[3]) });
  }
  escalas.sort((a, b) => a.desde - b.desde);
  for (let i = 0; i < escalas.length; i++) {
    const e = escalas[i];
    if (e.hasta !== null && e.hasta <= e.desde) return { escalas, error: `En "${e.desde}-${e.hasta}" el hasta debe ser mayor al desde` };
    if (i > 0 && (escalas[i - 1].hasta === null || escalas[i - 1].hasta! > e.desde)) return { escalas, error: "Las escalas se superponen" };
  }
  return { escalas };
}

/** % de la escala que corresponde a un rendimiento (desde inclusive, hasta exclusive). */
export function porcentajeEscala(escalas: Escala[], valor: number): number | null {
  const e = escalas.find((x) => valor >= x.desde && (x.hasta === null || valor < x.hasta));
  return e ? e.porcentaje : null;
}

export interface ComponentesCosto {
  insumos: Num;
  labores: Num; // servicio de labores (contratistas o costo propio)
  gastos: Num; // gastos agrícolas asignados/prorrateados
  transporte: Num; // costo logístico de la cosecha
  maquinaria?: Num; // maquinaria propia usada en las labores (Etapa 8)
}

/** Resultado de una siembra: costos por concepto, por ha y por tonelada, ingreso y margen. */
export function resultadoSiembra(ha: Num, toneladas: Num, ingreso: Num, c: ComponentesCosto) {
  const costoProductivo = d(c.insumos).add(d(c.labores)).add(d(c.gastos)).add(d(c.maquinaria ?? 0));
  const costoTotal = costoProductivo.add(d(c.transporte));
  const hectareas = d(ha);
  const tn = d(toneladas);
  const ing = d(ingreso);
  const porHa = (v: Decimal) => (hectareas.isZero() ? null : r2(v.div(hectareas)));
  const porTn = (v: Decimal) => (tn.isZero() ? null : r2(v.div(tn)));
  const margen = ing.sub(costoTotal);
  return {
    insumos: r2(d(c.insumos)), labores: r2(d(c.labores)), gastos: r2(d(c.gastos)), maquinaria: r2(d(c.maquinaria ?? 0)), transporte: r2(d(c.transporte)),
    costoProductivo: r2(costoProductivo), costoTotal: r2(costoTotal), ingreso: r2(ing), margen: r2(margen),
    costoHa: porHa(costoTotal), costoTn: porTn(costoTotal), costoProductivoTn: porTn(costoProductivo),
    ingresoHa: porHa(ing), margenHa: porHa(margen),
  };
}
