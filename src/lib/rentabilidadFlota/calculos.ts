// Rentabilidad de flota (FB-161): reglas puras (sin base de datos), testeables.
// Estado de resultados operativo por equipo:  EBIT = A (ingresos) − B (variables) − C (fijos) − D (depreciación).
// Sin EBITDA ni resultados financieros. Los gastos generales de flota (G) se muestran aparte y no se reparten.
import { Decimal } from "decimal.js";
import { cero, dec, repartir } from "../costos/calculos";

export type Seccion = "A" | "B" | "C" | "D";
export const SECCIONES: Record<Seccion | "G", string> = {
  A: "Ingresos",
  B: "Costos variables",
  C: "Costos fijos",
  D: "Depreciación",
  G: "Gastos generales de flota (no repartidos a equipos)",
};

export const LINEAS_RF = [
  ["fletes", "A", "Fletes"],
  ["retornos", "A", "Retornos"],
  // FB-243: los viajes de los clientes internos (Campo Fértil, Jorge…) y los movimientos internos, a su tarifa
  ["movimientoInterno", "A", "Movimiento interno"],
  ["serviciosAdicionales", "A", "Servicios adicionales"],
  ["otrosIngresos", "A", "Otros ingresos"],
  ["combustible", "B", "Combustible"],
  ["peajes", "B", "Peajes"],
  ["viaticos", "B", "Viáticos"],
  ["comisiones", "B", "Comisiones de choferes"],
  ["cargaDescarga", "B", "Carga y descarga"],
  ["gastosRetorno", "B", "Gastos de retorno"],
  ["reparacionesViaje", "B", "Reparaciones en viaje"],
  ["otrosVariables", "B", "Otros variables"],
  ["seguros", "C", "Seguros"],
  ["patentes", "C", "Patentes e impuestos"],
  ["revisionTecnica", "C", "Revisión técnica"],
  ["mantenimiento", "C", "Mantenimiento"],
  ["cubiertas", "C", "Cubiertas"],
  ["sueldos", "C", "Sueldos y cargas fijas"],
  ["otrosFijos", "C", "Otros fijos"],
  ["depreciacion", "D", "Depreciación"],
] as const;
export type LineaRF = (typeof LINEAS_RF)[number][0];
export const SECCION_DE = Object.fromEntries(LINEAS_RF.map(([k, s]) => [k, s])) as Record<LineaRF, Seccion>;
export const NOMBRE_LINEA = Object.fromEntries(LINEAS_RF.map(([k, , n]) => [k, n])) as Record<LineaRF, string>;
export const esLinea = (x: string): x is LineaRF => x in SECCION_DE;

/** Un importe del estado de resultados con su origen (trazabilidad). Se guarda tal cual en los cierres (JSON). */
export interface ItemRF {
  mes: string; // AAAA-MM
  linea: LineaRF;
  equipoId: number | null; // tractor o acoplado; null = general de flota
  importe: string; // decimal con signo (+ en su línea)
  concepto: string;
  origen: string; // viaje | gasto_viaje | combustible | mantenimiento | cubierta | gasto_flota | gasto_compartido | sueldo | ajuste_chofer | depreciacion | amortizacion | estimado_km | ingreso_flota | ajuste
  origenId: number | null;
  fecha: string | null;
  viajeId: number | null;
  // Para los importes de un viaje: con qué conjunto, chofer y cliente se hizo (filtros y nivel conjunto)
  camionId?: number | null;
  acopladoId?: number | null;
  choferId?: number | null;
  clienteId?: number | null;
  zonaId?: number | null;
  tipoViaje?: TipoViaje | null;
  reparto?: string | null; // de dónde sale la parte (gasto compartido, sueldo, conjunto)
  estimado?: boolean;
}
export type TipoViaje = "IDA" | "RETORNO" | "INTERNO";

export interface Resumen { ingresos: Decimal; variables: Decimal; fijos: Decimal; depreciacion: Decimal; costos: Decimal; ebit: Decimal; rentabilidad: Decimal | null }
export type Lineas = Record<LineaRF, Decimal>;
export const lineasVacias = (): Lineas => Object.fromEntries(LINEAS_RF.map(([k]) => [k, cero()])) as Lineas;

export function sumarLineas(items: ItemRF[]): Lineas {
  const l = lineasVacias();
  for (const i of items) l[i.linea] = l[i.linea].add(dec(i.importe));
  return l;
}
export function resumir(l: Lineas): Resumen {
  const s = (sec: Seccion) => LINEAS_RF.filter(([, x]) => x === sec).reduce((a, [k]) => a.add(l[k]), cero());
  const ingresos = s("A"), variables = s("B"), fijos = s("C"), depreciacion = s("D");
  const costos = variables.add(fijos).add(depreciacion);
  const ebit = ingresos.sub(costos);
  return { ingresos, variables, fijos, depreciacion, costos, ebit, rentabilidad: ingresos.isZero() ? null : ebit.div(ingresos).mul(100).toDecimalPlaces(1) };
}

// ─── Depreciación lineal ───

export interface ParamDepreciacion {
  fechaIncorporacion: Date | null;
  valorAdquisicion: Decimal.Value | { toString(): string } | null;
  valorResidual: Decimal.Value | { toString(): string } | null;
  vidaUtilMeses: number | null;
  fechaBaja?: Date | null;
}
export const mesIsoDe = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
/** Meses entre dos «AAAA-MM» (0 = el mismo). */
export const mesesEntre2 = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

export function tieneDepreciacion(p: ParamDepreciacion): boolean {
  return !!p.fechaIncorporacion && !!p.vidaUtilMeses && p.vidaUtilMeses > 0 && dec(p.valorAdquisicion).gt(0) && dec(p.valorAdquisicion).gte(dec(p.valorResidual));
}
/** Cuota mensual = (valor de adquisición − valor residual) / vida útil en meses (a centavos). */
export function cuotaMensual(p: ParamDepreciacion): Decimal {
  if (!tieneDepreciacion(p)) return cero();
  return dec(p.valorAdquisicion).sub(dec(p.valorResidual)).div(p.vidaUtilMeses!).toDecimalPlaces(2);
}
/**
 * Depreciación de un mes: desde el mes de incorporación (completo) durante la vida útil; el último mes ajusta el
 * redondeo para que la acumulada cierre exacto en (adquisición − residual). Después del mes de baja, nada.
 */
export function depreciacionDelMes(p: ParamDepreciacion, mes: string): Decimal {
  if (!tieneDepreciacion(p)) return cero();
  const k = mesesEntre2(mesIsoDe(p.fechaIncorporacion!), mes);
  if (k < 0 || k >= p.vidaUtilMeses!) return cero();
  if (p.fechaBaja && mes > mesIsoDe(p.fechaBaja)) return cero();
  const cuota = cuotaMensual(p);
  if (k === p.vidaUtilMeses! - 1) return dec(p.valorAdquisicion).sub(dec(p.valorResidual)).sub(cuota.mul(p.vidaUtilMeses! - 1));
  return cuota;
}
/** Situación al cierre de un mes: meses depreciados, acumulada y valor neto (adquisición − acumulada). */
export function estadoDepreciacion(p: ParamDepreciacion, hastaMes: string) {
  if (!tieneDepreciacion(p)) return null;
  const inicio = mesIsoDe(p.fechaIncorporacion!);
  let ultimo = hastaMes;
  if (p.fechaBaja && mesIsoDe(p.fechaBaja) < ultimo) ultimo = mesIsoDe(p.fechaBaja);
  const meses = Math.max(0, Math.min(p.vidaUtilMeses!, mesesEntre2(inicio, ultimo) + 1));
  const base = dec(p.valorAdquisicion).sub(dec(p.valorResidual));
  const acumulada = meses >= p.vidaUtilMeses! ? base : cuotaMensual(p).mul(meses);
  return {
    cuota: cuotaMensual(p), mesesDepreciados: meses, acumulada, valorNeto: dec(p.valorAdquisicion).sub(acumulada),
    terminada: meses >= p.vidaUtilMeses!, dadoDeBaja: !!p.fechaBaja && mesIsoDe(p.fechaBaja) <= hastaMes,
  };
}

// ─── Repartos ───

export const CRITERIOS_REPARTO = [
  ["KM", "Kilómetros recorridos en el mes"],
  ["VIAJES", "Cantidad de viajes del mes"],
  ["DIAS", "Días trabajados en el mes (días con viaje)"],
  ["VALOR_ASEGURADO", "Valor asegurado de cada equipo"],
  ["IGUALES", "Partes iguales"],
  ["MANUAL", "Porcentaje manual por equipo"],
] as const;
export type CriterioReparto = (typeof CRITERIOS_REPARTO)[number][0];
export const NOMBRE_CRITERIO = Object.fromEntries(CRITERIOS_REPARTO) as Record<CriterioReparto, string>;

export interface BaseReparto { km: number; viajes: number; dias: number; valorAsegurado: number; porcentaje: number }
/**
 * Reparte un gasto compartido entre los equipos según el criterio. Si nadie tiene base (ej. ningún equipo hizo km),
 * se reparte en partes iguales y se avisa. La suma de las partes es exactamente el total (centavos al mayor).
 */
export function repartirGasto(total: Decimal.Value, criterio: CriterioReparto, bases: Map<number, BaseReparto>): { partes: Map<number, Decimal>; pesos: Map<number, number>; igualesPorFaltaDeBase: boolean } {
  const peso = (b: BaseReparto) => criterio === "KM" ? b.km : criterio === "VIAJES" ? b.viajes : criterio === "DIAS" ? b.dias : criterio === "VALOR_ASEGURADO" ? b.valorAsegurado : criterio === "MANUAL" ? b.porcentaje : 1;
  const pesos = new Map([...bases].map(([id, b]) => [id, Math.max(0, peso(b))]));
  const igualesPorFaltaDeBase = bases.size > 0 && [...pesos.values()].every((p) => p === 0);
  return { partes: repartir(total, pesos), pesos, igualesPorFaltaDeBase };
}

/** Días de [desde, hasta] (hasta null = abierto) que caen en [ini, fin] (fechas sin hora, extremos incluidos). */
export function diasSuperpuestos(desde: Date, hasta: Date | null, ini: Date, fin: Date): number {
  const a = Math.max(desde.getTime(), ini.getTime());
  const b = Math.min((hasta ?? fin).getTime(), fin.getTime());
  return b < a ? 0 : Math.round((b - a) / 86400000) + 1;
}

// ─── Conjuntos tractor + acoplado ───

/** Clave de un conjunto: «camionId|acopladoId» (acoplado vacío = tractor solo; tractor vacío = acoplado sin tractor). */
export const claveConjunto = (camionId: number | null, acopladoId: number | null) => `${camionId ?? ""}|${acopladoId ?? ""}`;

/**
 * Lleva los importes a conjuntos (tractor + acoplado) sin duplicar:
 * · los de un viaje, al conjunto con que se hizo;
 * · los del equipo que no son de un viaje (fijos, depreciación, combustible sin viaje…), a sus conjuntos del mes
 *   según los pesos (días de asociación; si no hay, viajes juntos); sin pesos, al equipo solo.
 * Cada parte lleva el texto del reparto. La suma por importe es exacta.
 */
export function itemsPorConjunto(items: ItemRF[], pesos: Map<string, Map<string, number>>, esAcoplado: (id: number) => boolean): (ItemRF & { conjunto: string })[] {
  const res: (ItemRF & { conjunto: string })[] = [];
  for (const i of items) {
    if (i.equipoId === null) continue; // generales: no van a conjuntos
    if (i.viajeId && i.camionId) { res.push({ ...i, conjunto: claveConjunto(i.camionId, i.acopladoId ?? null) }); continue; }
    const p = pesos.get(`${i.mes}|${i.equipoId}`);
    if (!p || !p.size) { res.push({ ...i, conjunto: esAcoplado(i.equipoId) ? claveConjunto(null, i.equipoId) : claveConjunto(i.equipoId, null) }); continue; }
    const total = [...p.values()].reduce((a, b) => a + b, 0);
    for (const [conj, parte] of repartir(dec(i.importe), p)) {
      if (parte.isZero() && p.size > 1) continue;
      res.push({ ...i, importe: parte.toString(), conjunto: conj, reparto: p.size > 1 ? `${i.reparto ? `${i.reparto} · ` : ""}parte del conjunto: ${p.get(conj)} de ${total} días` : i.reparto ?? null });
    }
  }
  return res;
}

// ─── Indicadores ───

export interface IndicadoresEquipo {
  km: number; kmCargados: number; litros: number; viajes: number; viajesSinRetorno: number;
  retornosCargados: number; retornosParciales: number; retornosVacios: number;
  diasPeriodo: number; diasTrabajando: number; parado: Record<MotivoParada, number>;
}
export const MOTIVOS_PARADA = [
  ["FALTA_ASIGNACION", "Falta de asignación"],
  ["MANTENIMIENTO", "Mantenimiento"],
  ["ESPERA_CARGA", "Espera de carga"],
  ["DOCUMENTACION", "Documentación"],
  ["OTRO", "Otros"],
] as const;
export type MotivoParada = (typeof MOTIVOS_PARADA)[number][0];
export const indicadoresVacios = (): IndicadoresEquipo => ({ km: 0, kmCargados: 0, litros: 0, viajes: 0, viajesSinRetorno: 0, retornosCargados: 0, retornosParciales: 0, retornosVacios: 0, diasPeriodo: 0, diasTrabajando: 0, parado: { FALTA_ASIGNACION: 0, MANTENIMIENTO: 0, ESPERA_CARGA: 0, DOCUMENTACION: 0, OTRO: 0 } });
export function sumarIndicadores(a: IndicadoresEquipo, b: IndicadoresEquipo): IndicadoresEquipo {
  const r = indicadoresVacios();
  for (const k of ["km", "kmCargados", "litros", "viajes", "viajesSinRetorno", "retornosCargados", "retornosParciales", "retornosVacios", "diasPeriodo", "diasTrabajando"] as const) r[k] = a[k] + b[k];
  for (const [m] of MOTIVOS_PARADA) r.parado[m] = a.parado[m] + b.parado[m];
  return r;
}

/** Indicadores derivados: por km, rentabilidad, % cargados/vacíos, L/100 km, días. */
export function indicadores(r: Resumen, l: Lineas, x: IndicadoresEquipo) {
  const porKm = (v: Decimal) => (x.km > 0 ? v.div(x.km).toDecimalPlaces(2) : null);
  const parados = MOTIVOS_PARADA.filter(([m]) => m !== "FALTA_ASIGNACION").reduce((a, [m]) => a + x.parado[m], 0);
  const disponibles = Math.max(0, x.diasPeriodo - parados);
  return {
    ingresoKm: porKm(r.ingresos), costoKm: porKm(r.costos), resultadoKm: porKm(r.ebit), rentabilidad: r.rentabilidad,
    pctCargados: x.km > 0 ? Math.round(Math.min(x.kmCargados, x.km) / x.km * 1000) / 10 : null,
    pctVacios: x.km > 0 ? Math.round(Math.max(0, x.km - x.kmCargados) / x.km * 1000) / 10 : null,
    litros100: x.km > 0 && x.litros > 0 ? Math.round(x.litros / x.km * 10000) / 100 : null,
    mantenimientoKm: porKm(l.mantenimiento.add(l.cubiertas)),
    diasDisponibles: disponibles, diasTrabajando: x.diasTrabajando, diasParados: parados,
    diasMantenimiento: x.parado.MANTENIMIENTO,
    // Disponible pero sin viaje: falta de asignación
    diasSinAsignacion: Math.max(0, disponibles - x.diasTrabajando),
  };
}

// ─── Viaje (circuito ida + retorno) ───

export type EstadoRetorno = "CARGADO" | "PARCIAL" | "VACIO" | "SIN_RETORNO" | "NO_APLICA" | "PENDIENTE";
export const NOMBRE_RETORNO: Record<EstadoRetorno, string> = { CARGADO: "Cargado", PARCIAL: "Parcial", VACIO: "Vacío", SIN_RETORNO: "Sin retorno", NO_APLICA: "No aplica", PENDIENTE: "Pendiente" };

/**
 * Cómo volvió el camión: con viaje de retorno (cargado, o parcial si el retorno tuvo km vacíos), vacío o sin retorno
 * (marcado en el viaje), o pendiente/no aplica. En un regreso vacío sin km cargados se toman los km de la ida.
 */
export function retornoDe(ida: { retornoEstado: string; kmVaciosRegreso: number | null; kmIda: number }, retorno: { kmVacios: number | null } | null): { estado: EstadoRetorno; kmVacioRegreso: number } {
  if (retorno) return { estado: (retorno.kmVacios ?? 0) > 0 ? "PARCIAL" : "CARGADO", kmVacioRegreso: 0 };
  if (ida.retornoEstado === "VACIO") return { estado: "VACIO", kmVacioRegreso: ida.kmVaciosRegreso ?? ida.kmIda };
  if (ida.retornoEstado === "SIN_RETORNO") return { estado: "SIN_RETORNO", kmVacioRegreso: ida.kmVaciosRegreso ?? 0 };
  if (ida.retornoEstado === "NO_APLICA") return { estado: "NO_APLICA", kmVacioRegreso: ida.kmVaciosRegreso ?? 0 };
  return { estado: "PENDIENTE", kmVacioRegreso: 0 };
}

// ─── Clasificación de los movimientos de origen ───

/** Gasto de flota (por su categoría) → línea. Peajes son variables; el resto, fijos del equipo. */
export function lineaGastoFlota(codigo: string, nombre: string | null | undefined, lineaConfigurada: string | null | undefined): LineaRF {
  const n = nombre ?? "";
  if (codigo === "PEAJE" || lineaConfigurada === "peajes") return "peajes";
  if (codigo === "SEGURO" || /seguro/i.test(n)) return "seguros";
  if (codigo === "PATENTE" || /patente|impuesto/i.test(n)) return "patentes";
  if (codigo === "VTV" || lineaConfigurada === "revisionTecnica") return "revisionTecnica";
  if (codigo === "LEYES_SOCIALES" || lineaConfigurada === "leyesSociales") return "sueldos";
  return "otrosFijos";
}

export const TIPOS_GASTO_VIAJE = [
  ["PEAJE", "Peaje"],
  ["VIATICO", "Viático"],
  ["CARGA_DESCARGA", "Carga y descarga"],
  ["REPARACION", "Reparación en viaje"],
  ["OTRO", "Otro"],
] as const;

/** Gasto de un viaje → línea. «Otro» en un viaje de retorno cuenta como gasto de retorno. */
export function lineaGastoViaje(tipo: string, esRetorno: boolean): LineaRF {
  if (tipo === "PEAJE") return "peajes";
  if (tipo === "VIATICO") return "viaticos";
  if (tipo === "CARGA_DESCARGA") return "cargaDescarga";
  if (tipo === "REPARACION") return "reparacionesViaje";
  return esRetorno ? "gastosRetorno" : "otrosVariables";
}
