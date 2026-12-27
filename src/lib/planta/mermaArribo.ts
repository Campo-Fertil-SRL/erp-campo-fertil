// FB-474: el neto de una carta de porte recibida: bruto − tara − mermas (humedad por la tabla del cereal, volátil,
// manipuleo y zaranda), cada una como % de los kg sin merma (como en los ingresos, FB-208). Sirve en el navegador y en el
// servidor. A ARCA, en la confirmación definitiva, van el bruto y la tara; las mermas y este neto van al certificado.
import { humedadParaTabla, pctMermaHumedad, type ReglasMerma } from "./calculos";

export interface PesadaCalculada {
  kgSinMerma: number; porTabla: boolean;
  pct: { humedad: number; volatil: number; manipuleo: number; zaranda: number };
  kg: { humedad: number; volatil: number; manipuleo: number; zaranda: number };
  mermaKg: number; neto: number;
}

/** La merma por humedad de la tabla del cereal (null si no tiene tabla). */
export const mermaHumedadDeTabla = (r: ReglasMerma | null | undefined, humedad: number) => pctMermaHumedad(r, humedadParaTabla(r, humedad, null));

/** Todo sale de las mermas del cereal; lo escrito (merma por humedad, volátil, manipuleo, zaranda) manda. */
export function calcularArribo(x: { bruto: number; tara: number; humedad: number; volatil: number; manipuleo: number; mermaHumedad?: number | null; zaranda?: number | null }, r: ReglasMerma | null | undefined): PesadaCalculada {
  const kgSinMerma = Math.max(0, x.bruto - x.tara);
  const tabla = mermaHumedadDeTabla(r, x.humedad);
  const pct = { humedad: x.mermaHumedad ?? tabla ?? 0, volatil: x.volatil, manipuleo: x.manipuleo, zaranda: x.zaranda ?? r?.zaranda ?? 0 };
  const kgDe = (p: number) => Math.round((kgSinMerma * p) / 100);
  const kg = { humedad: kgDe(pct.humedad), volatil: kgDe(pct.volatil), manipuleo: kgDe(pct.manipuleo), zaranda: kgDe(pct.zaranda) };
  const mermaKg = kg.humedad + kg.volatil + kg.manipuleo + kg.zaranda;
  return { kgSinMerma, porTabla: tabla !== null, pct, kg, mermaKg, neto: kgSinMerma - mermaKg };
}
