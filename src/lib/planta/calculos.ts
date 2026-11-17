// Cálculos de un ingreso a planta (FB-160), sin base de datos (los usa también el formulario).
// · Kg con merma (= a liquidar) = kg sin merma − merma. Sin merma cargada se propone la de humedad: kg × puntos / 100
//   (FB-189).
// · Puntos de humedad = humedad de entrada − humedad a la que se dejó (nunca negativos), redondeados al entero
//   (FB-213: siempre hacia arriba: 1,1 → 2; 1,5 → 2; 3,6 → 4): el secado se cobra por punto entero.
// · Servicios en U$D (precio por tonelada): paritaria y fumigación = kg sin merma × precio / 1000;
//   secado = kg sin merma × precio × puntos / 1000. Inhibidor de olor (FB-163): como la fumigación. En pesos con el dólar del ingreso (BNA divisa venta propuesto, editable), más IVA.
import { Decimal } from "decimal.js";

export const OPERACIONES: [string, string][] = [["PROPIO", "Propio (campo nuestro)"], ["ACOPIO", "Acopio de un tercero (sigue siendo de él)"], ["COMPRA", "Compra a un tercero"], ["CANJE", "Canje con un tercero"]];
export const ESTADOS_SERVICIO: [string, string][] = [["PENDIENTE", "Pendiente"], ["FACTURADO", "Facturado"], ["COBRADO", "Cobrado"], ["DESCONTADO", "Descontado"]];
/** FB-165: los servicios del cereal propio (Campo Fértil) no se facturan: son gasto del campo (estado agrícola). */
export const ESTADO_INTERNO = "INTERNO";
export const nombreEstadoServicio = (k: string) => (k === ESTADO_INTERNO ? "Propio: gasto del campo" : ESTADOS_SERVICIO.find(([x]) => x === k)?.[1] ?? k);
export const SERVICIOS: [string, string][] = [["PARITARIA", "Paritaria (carga y descarga)"], ["SECADO", "Secado"], ["FUMIGACION", "Fumigación"], ["INHIBIDOR", "Inhibidor de olor"]];

export interface EntradaCalculo {
  kgSinMerma: number; mermaKg: number; humedad: number | null; humedadFinal: number | null;
  precioParitaria: number | null; precioSecado: number | null; precioFumigacion: number | null; precioInhibidor?: number | null;
  tipoCambio: number | null; alicuotaIva: number;
}

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Puntos de humedad: humedad de entrada − a la que se dejó (nunca negativos), redondeados al entero siempre hacia
 *  arriba (FB-213: 1,1 → 2; 1,5 → 2; 3,6 → 4; 3,0 → 3). */
export function puntosHumedad(humedad: number | null, humedadFinal: number | null): Decimal | null {
  return humedad !== null && humedadFinal !== null ? Decimal.max(0, new Decimal(humedad).sub(humedadFinal)).toDecimalPlaces(0, Decimal.ROUND_UP) : null;
}

/**
 * FB-189: merma por humedad que se propone = kg de descarga − kg de descarga × (100 − puntos) / 100, es decir
 * kg × puntos / 100, redondeada al kg (ej. 31.800 kg con 4 puntos → 1.272 kg de merma, 30.528 kg con merma).
 */
export function mermaPorHumedad(kgSinMerma: number, puntos: Decimal | null): number {
  if (!puntos || puntos.lte(0) || !(kgSinMerma > 0)) return 0;
  return new Decimal(kgSinMerma).mul(puntos).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * FB-208/214: mermas de cada cereal. La de humedad sale de su tabla (humedad % → merma %). La humedad que se busca en
 * la tabla es la humedad base del cereal + lo que se secó (humedad de ingreso − humedad a la que se dejó); ej. colza
 * base 8,5, entra con 19,4 y se seca a 11,9 → se busca 16,0. Se toma la fila más alta que no la supera; hasta la
 * humedad base no hay merma. Sin humedad final (no se secó) se busca la de ingreso. Volátil, manipuleo y zaranda son
 * % fijos del cereal. Todo es % sobre los kg sin merma y se suma. Sin tabla cargada, la de humedad es kg × puntos / 100.
 */
export interface ReglasMerma { base: number | null; tabla: { humedad: number; pct: number }[]; volatil: number; manipuleo: number; zaranda: number }

/** Humedad con la que se entra a la tabla (FB-214). */
export function humedadParaTabla(r: Pick<ReglasMerma, "base"> | null | undefined, humedad: number | null, humedadFinal: number | null): number | null {
  if (humedad === null) return null;
  if (r?.base === null || r?.base === undefined || humedadFinal === null) return humedad;
  return new Decimal(r.base).add(Decimal.max(0, new Decimal(humedad).sub(humedadFinal))).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();
}

export function pctMermaHumedad(r: ReglasMerma | null | undefined, humedadTabla: number | null): number | null {
  if (!r?.tabla.length) return null;
  if (humedadTabla === null || (r.base !== null && humedadTabla <= r.base)) return 0;
  const filas = r.tabla.filter((f) => f.humedad <= humedadTabla + 1e-9);
  return filas.length ? filas.reduce((a, f) => (f.humedad > a.humedad ? f : a)).pct : 0;
}

export function mermaPropuesta(kgSinMerma: number, humedad: number | null, humedadFinal: number | null, puntos: Decimal | null, r?: ReglasMerma | null) {
  const buscada = humedadParaTabla(r, humedad, humedadFinal);
  const tabla = pctMermaHumedad(r, buscada);
  const hum = tabla ?? (puntos && puntos.gt(0) ? puntos.toNumber() : 0);
  const pct = new Decimal(hum).add(r?.volatil ?? 0).add(r?.manipuleo ?? 0).add(r?.zaranda ?? 0);
  const kg = kgSinMerma > 0 && pct.gt(0) ? new Decimal(kgSinMerma).mul(pct).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : 0;
  return { kg, detalle: { humedad: hum, porTabla: tabla !== null, buscada, volatil: r?.volatil ?? 0, manipuleo: r?.manipuleo ?? 0, zaranda: r?.zaranda ?? 0, total: pct.toNumber() } };
}

export function calcularIngreso(e: EntradaCalculo) {
  const kgConMerma = e.kgSinMerma - e.mermaKg;
  const puntos = puntosHumedad(e.humedad, e.humedadFinal);
  const t = new Decimal(e.kgSinMerma).div(1000);
  const usdParitaria = r2(t.mul(e.precioParitaria ?? 0));
  const usdFumigacion = r2(t.mul(e.precioFumigacion ?? 0));
  const usdInhibidor = r2(t.mul(e.precioInhibidor ?? 0));
  const usdSecado = r2(t.mul(e.precioSecado ?? 0).mul(puntos ?? 0));
  const totalUsd = usdParitaria.add(usdFumigacion).add(usdSecado).add(usdInhibidor);
  const neto = e.tipoCambio ? r2(totalUsd.mul(e.tipoCambio)) : new Decimal(0);
  const iva = r2(neto.mul(e.alicuotaIva).div(100));
  return { kgConMerma, puntos, usdParitaria, usdSecado, usdFumigacion, usdInhibidor, totalUsd, neto, iva, total: neto.add(iva) };
}
