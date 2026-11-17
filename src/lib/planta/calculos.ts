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
 * FB-208: mermas de cada cereal. La de humedad sale de su tabla (humedad % → merma %): con la humedad de entrada se
 * toma la fila más alta que no la supera; si la humedad no pasa la humedad base del cereal, no hay merma por humedad.
 * Volátil, manipuleo y zaranda son % fijos del cereal. Todos son % sobre los kg sin merma y se suman. Sin tabla
 * cargada para el cereal, la de humedad se toma como antes: kg × puntos / 100.
 */
export interface ReglasMerma { base: number | null; tabla: { humedad: number; pct: number }[]; volatil: number; manipuleo: number; zaranda: number }

export function pctMermaHumedad(r: ReglasMerma | null | undefined, humedad: number | null): number | null {
  if (!r?.tabla.length) return null;
  if (humedad === null || (r.base !== null && humedad <= r.base)) return 0;
  const filas = r.tabla.filter((f) => f.humedad <= humedad);
  return filas.length ? filas.reduce((a, f) => (f.humedad > a.humedad ? f : a)).pct : 0;
}

export function mermaPropuesta(kgSinMerma: number, humedad: number | null, puntos: Decimal | null, r?: ReglasMerma | null) {
  const tabla = pctMermaHumedad(r, humedad);
  const hum = tabla ?? (puntos && puntos.gt(0) ? puntos.toNumber() : 0);
  const pct = new Decimal(hum).add(r?.volatil ?? 0).add(r?.manipuleo ?? 0).add(r?.zaranda ?? 0);
  const kg = kgSinMerma > 0 && pct.gt(0) ? new Decimal(kgSinMerma).mul(pct).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : 0;
  return { kg, detalle: { humedad: hum, porTabla: tabla !== null, volatil: r?.volatil ?? 0, manipuleo: r?.manipuleo ?? 0, zaranda: r?.zaranda ?? 0, total: pct.toNumber() } };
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
