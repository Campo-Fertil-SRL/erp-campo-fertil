// Reglas puras de costos y rentabilidad (sin base de datos).
import { Decimal } from "decimal.js";

export const cero = () => new Decimal(0);
export const dec = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v instanceof Decimal ? v : typeof v === "object" ? v.toString() : v);

/**
 * Reparte un importe entre claves según sus pesos, redondeando a centavos: la diferencia de redondeo
 * va a la clave de mayor peso para que la suma de las partes sea exactamente el total.
 * Si todos los pesos son cero, reparte en partes iguales.
 */
export function repartir<K>(total: Decimal.Value, pesos: Map<K, number>): Map<K, Decimal> {
  const res = new Map<K, Decimal>();
  const claves = [...pesos.keys()];
  if (!claves.length) return res;
  const t = dec(total);
  const suma = [...pesos.values()].reduce((a, b) => a + b, 0);
  const peso = (k: K) => (suma > 0 ? pesos.get(k)! / suma : 1 / claves.length);
  let asignado = cero();
  for (const k of claves) {
    const parte = t.mul(peso(k)).toDecimalPlaces(2);
    res.set(k, parte);
    asignado = asignado.add(parte);
  }
  const mayor = claves.reduce((a, b) => (peso(b) > peso(a) ? b : a));
  res.set(mayor, res.get(mayor)!.add(t.sub(asignado)));
  return res;
}

/** Días calendario del período (ambos extremos incluidos). */
export const diasPeriodo = (desde: Date, hasta: Date) => Math.max(1, Math.round((hasta.getTime() - desde.getTime()) / 86400000) + 1);

/** Sueldo fijo mensual prorrateado a los días del período (mes comercial de 30 días). */
export function sueldoProrrateado(sueldoMensual: Decimal.Value | null | undefined, dias: number) {
  return dec(sueldoMensual).mul(dias).div(30).toDecimalPlaces(2);
}

export interface ComponentesCamion {
  ingresos: Decimal;
  chofer: Decimal; // comisiones de sus viajes + sueldo fijo prorrateado
  combustible: Decimal;
  peajes: Decimal;
  viaticos: Decimal;
  gastosViaje: Decimal; // otros gastos de los viajes
  mantenimiento: Decimal; // mano de obra + repuestos
  cubiertas: Decimal;
  segurosImpuestos: Decimal; // seguro, patente, VTV
  otros: Decimal; // lavado, multas, otros gastos de flota
}

export const NOMBRES_COMPONENTES: Record<Exclude<keyof ComponentesCamion, "ingresos">, string> = {
  chofer: "Chofer (comisiones y sueldo)",
  combustible: "Combustible",
  peajes: "Peajes",
  viaticos: "Viáticos",
  gastosViaje: "Otros gastos de viaje",
  mantenimiento: "Mantenimiento y repuestos",
  cubiertas: "Cubiertas",
  segurosImpuestos: "Seguros, patentes y VTV",
  otros: "Otros gastos de flota",
};

export function componentesVacios(): ComponentesCamion {
  return { ingresos: cero(), chofer: cero(), combustible: cero(), peajes: cero(), viaticos: cero(), gastosViaje: cero(), mantenimiento: cero(), cubiertas: cero(), segurosImpuestos: cero(), otros: cero() };
}

export function costoTotal(c: ComponentesCamion) {
  return (Object.keys(NOMBRES_COMPONENTES) as (keyof typeof NOMBRES_COMPONENTES)[]).reduce((a, k) => a.add(c[k]), cero());
}

/** Indicadores de un camión en el período: margen, por km, y aprovechamiento (días con viaje / días del período). */
export function indicadoresCamion(c: ComponentesCamion, km: number, dias: { periodo: number; parado: number; conViaje: number }) {
  const costo = costoTotal(c);
  const margen = c.ingresos.sub(costo);
  const porKm = (v: Decimal) => (km > 0 ? v.div(km).toDecimalPlaces(2) : null);
  return {
    costo,
    margen,
    margenPorc: c.ingresos.isZero() ? null : margen.div(c.ingresos).mul(100).toDecimalPlaces(1),
    costoKm: porKm(costo),
    ingresoKm: porKm(c.ingresos),
    margenKm: porKm(margen),
    diasTrabajando: dias.conViaje,
    diasParado: dias.parado,
    diasDisponible: Math.max(0, Math.round((dias.periodo - dias.parado - dias.conViaje) * 10) / 10),
    productivoPorc: Math.round((dias.conViaje / dias.periodo) * 1000) / 10,
  };
}

/** Km recorridos en el período según el odómetro de las cargas: última lectura del período − última anterior (o primera del período). */
export function kmPorOdometro(lecturasPeriodo: number[], ultimaAnterior: number | null) {
  if (!lecturasPeriodo.length) return 0;
  const fin = Math.max(...lecturasPeriodo);
  const ini = ultimaAnterior ?? Math.min(...lecturasPeriodo);
  return Math.max(0, fin - ini);
}

/** $/km estimado que rige en un mes (FB-155): el último cargado de ese tipo con «desde» hasta ese mes. */
export function costoKmDelMes(registros: { tipo?: string; desde: Date; valor: { toString(): string } }[], mes: Date, tipo?: string): Decimal {
  const r = registros.filter((x) => (!tipo || x.tipo === tipo) && x.desde.getTime() <= mes.getTime()).sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
  return r ? dec(r.valor) : cero();
}
