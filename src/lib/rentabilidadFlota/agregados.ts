// Rentabilidad de flota (FB-161): agrupaciones puras sobre los meses ya calculados (o cerrados).
// Cada importe pertenece a UN equipo (o a la flota en general): al sumar por tractor, acoplado, conjunto o flota no
// se cuenta dos veces. En el nivel conjunto, lo del equipo que no es de un viaje se reparte con suma exacta.
import { Decimal } from "decimal.js";
import { cero, dec } from "../costos/calculos";
import {
  indicadores, indicadoresVacios, itemsPorConjunto, lineasVacias, resumir, sumarIndicadores, sumarLineas,
  type IndicadoresEquipo, type ItemRF, type LineaRF, type Lineas, type Resumen, type TipoViaje,
} from "./calculos";
import type { MesFlota, ViajeRF } from "./motor";

export type Nivel = "camion" | "acoplado" | "conjunto" | "flota";
export interface FiltrosRF { camionId?: number | null; acopladoId?: number | null; choferId?: number | null; clienteId?: number | null; tipoViaje?: TipoViaje | null; zonaId?: number | null }
/** Filtros que solo se pueden aplicar a lo que es de un viaje. */
export const filtraPorViaje = (f: FiltrosRF) => !!(f.choferId || f.clienteId || f.tipoViaje || f.zonaId);

function cumpleViaje(i: { choferId?: number | null; clienteId?: number | null; tipoViaje?: TipoViaje | null; tipo?: TipoViaje; zonaId?: number | null }, f: FiltrosRF) {
  if (f.choferId && i.choferId !== f.choferId) return false;
  if (f.clienteId && i.clienteId !== f.clienteId) return false;
  if (f.tipoViaje && (i.tipoViaje ?? i.tipo) !== f.tipoViaje) return false;
  if (f.zonaId && i.zonaId !== f.zonaId) return false;
  return true;
}
/** Con filtro de chofer/cliente/tipo/zona quedan solo los importes de esos viajes (los fijos no son de un viaje). */
export function filtrarItems(items: ItemRF[], f: FiltrosRF): ItemRF[] {
  if (!filtraPorViaje(f)) return items;
  return items.filter((i) => i.viajeId !== null && cumpleViaje(i, f));
}

export interface FilaEstado { clave: string; equipoIds: number[]; lineas: Lineas; resumen: Resumen; ind: IndicadoresEquipo; indicadores: ReturnType<typeof indicadores>; items: number }

/** Clave de la fila de cada importe según el nivel (null = no va a ninguna: general de flota). */
function porNivel(meses: MesFlota[], nivel: Nivel, cat: Map<number, string>, f: FiltrosRF): (ItemRF & { clave: string })[] {
  const esAcop = (id: number) => cat.get(id) === "ACOPLADO";
  const todos = meses.flatMap((m) => filtrarItems(m.items, f));
  if (nivel === "conjunto") {
    const pesos = new Map<string, Map<string, number>>();
    for (const m of meses) for (const [k, p] of Object.entries(m.pesosConjunto)) pesos.set(k, new Map(Object.entries(p)));
    return itemsPorConjunto(todos, pesos, esAcop).map((i) => ({ ...i, clave: i.conjunto }));
  }
  return todos.filter((i) => i.equipoId !== null && (nivel === "flota" || (nivel === "acoplado") === esAcop(i.equipoId))).map((i) => ({ ...i, clave: nivel === "flota" ? "flota" : String(i.equipoId) }));
}

/** Indicadores de una fila: los del equipo (tractor o acoplado); de un conjunto, los de sus viajes; de la flota, los de los tractores. */
function indicadoresFila(meses: MesFlota[], nivel: Nivel, clave: string, cat: Map<number, string>, f: FiltrosRF): IndicadoresEquipo {
  let r = indicadoresVacios();
  const conViajes = filtraPorViaje(f) || nivel === "conjunto";
  for (const m of meses) {
    if (!conViajes) {
      for (const [id, x] of Object.entries(m.equipos)) {
        const ok = nivel === "flota" ? cat.get(Number(id)) === "CAMION" : id === clave;
        if (ok) r = sumarIndicadores(r, x);
      }
      continue;
    }
    // Desde los viajes (filtrados): km, cargados, viajes, retornos y días con viaje
    const vs = m.viajes.filter((v) => cumpleViaje(v, f) && (nivel === "flota" || (nivel === "camion" ? String(v.camionId) === clave : nivel === "acoplado" ? String(v.acopladoId) === clave : `${v.camionId}|${v.acopladoId ?? ""}` === clave)));
    const x = indicadoresVacios();
    x.km = vs.reduce((a, v) => a + v.km + v.kmVacioRegreso, 0);
    x.kmCargados = vs.reduce((a, v) => a + v.kmCargados, 0);
    x.viajes = vs.length;
    x.diasTrabajando = new Set(vs.map((v) => `${v.camionId}|${v.fecha}`)).size;
    for (const v of vs) {
      if (v.retorno === "VACIO" || v.retorno === "SIN_RETORNO") x.viajesSinRetorno++;
      if (v.retorno === "CARGADO") x.retornosCargados++;
      if (v.retorno === "PARCIAL") x.retornosParciales++;
      if (v.retorno === "VACIO") x.retornosVacios++;
    }
    r = sumarIndicadores(r, x);
  }
  return r;
}

/** Estado de resultados del período por tractor, acoplado, conjunto o flota (+ generales de flota aparte). */
export function estadoPorNivel(meses: MesFlota[], nivel: Nivel, cat: Map<number, string>, f: FiltrosRF = {}) {
  const items = porNivel(meses, nivel, cat, f);
  const grupos = new Map<string, (ItemRF & { clave: string })[]>();
  for (const i of items) { const g = grupos.get(i.clave) ?? []; g.push(i); grupos.set(i.clave, g); }
  // Equipos sin importes pero con días/km también aparecen (equipo parado sin costos cargados)
  if (nivel === "camion" || nivel === "acoplado") for (const m of meses) for (const [id, x] of Object.entries(m.equipos)) if ((cat.get(Number(id)) === "ACOPLADO") === (nivel === "acoplado") && (x.km > 0 || x.viajes > 0) && !grupos.has(id)) grupos.set(id, []);
  let filas: FilaEstado[] = [...grupos].map(([clave, its]) => {
    const lineas = sumarLineas(its);
    const resumen = resumir(lineas);
    const ind = indicadoresFila(meses, nivel, clave, cat, f);
    return { clave, equipoIds: clave.split("|").filter(Boolean).map(Number), lineas, resumen, ind, indicadores: indicadores(resumen, lineas, ind), items: its.length };
  });
  if (f.camionId) filas = filas.filter((x) => (nivel === "conjunto" ? x.clave.split("|")[0] === String(f.camionId) : nivel === "camion" ? x.clave === String(f.camionId) : true));
  if (f.acopladoId) filas = filas.filter((x) => (nivel === "conjunto" ? x.clave.split("|")[1] === String(f.acopladoId) : nivel === "acoplado" ? x.clave === String(f.acopladoId) : true));
  filas.sort((a, b) => b.resumen.ebit.cmp(a.resumen.ebit));
  // Generales de flota (sin equipo): se muestran aparte, nunca repartidos
  const generalesItems = filtraPorViaje(f) ? [] : meses.flatMap((m) => m.items.filter((i) => i.equipoId === null));
  const generales = sumarLineas(generalesItems);
  const totalLineas = lineasVacias();
  for (const x of filas) for (const k of Object.keys(totalLineas) as LineaRF[]) totalLineas[k] = totalLineas[k].add(x.lineas[k]);
  const total = resumir(totalLineas);
  const rg = resumir(generales);
  const totalGenerales = rg.costos.sub(rg.ingresos); // neto de generales (son costos)
  return { filas, total: { lineas: totalLineas, resumen: total }, generales, totalGenerales, resultadoDespuesDeGenerales: total.ebit.sub(totalGenerales) };
}

/** Importes que componen una línea (para el detalle), del nivel/fila elegidos; mes null = todo el período. */
export function itemsDeLinea(meses: MesFlota[], nivel: Nivel, clave: string | null, linea: LineaRF, cat: Map<number, string>, f: FiltrosRF = {}, mes: string | null = null) {
  const items = clave === "generales"
    ? meses.flatMap((m) => m.items.filter((i) => i.equipoId === null))
    : porNivel(meses, nivel, cat, f).filter((i) => !clave || i.clave === clave);
  return items.filter((i) => i.linea === linea && (!mes || i.mes === mes)).sort((a, b) => a.mes.localeCompare(b.mes) || (a.fecha ?? "").localeCompare(b.fecha ?? ""));
}

/** Evolución mensual de una fila (o de toda la flota con clave null). */
export function evolucionMensual(meses: MesFlota[], nivel: Nivel, clave: string | null, cat: Map<number, string>, f: FiltrosRF = {}) {
  return meses.map((m) => {
    const e = estadoPorNivel([m], clave ? nivel : "flota", cat, f);
    const fila = clave ? e.filas.find((x) => x.clave === clave) : e.filas[0];
    const lineas = fila?.lineas ?? lineasVacias();
    const resumen = resumir(lineas);
    const ind = fila?.ind ?? indicadoresVacios();
    return { mes: m.mes, cerrado: !!m.cerrado, lineas, resumen, ind, indicadores: indicadores(resumen, lineas, ind), generales: clave ? cero() : e.totalGenerales };
  });
}

// ─── Rentabilidad por viaje (circuito ida + retorno) ───

export interface FilaViaje {
  viaje: ViajeRF; retornoViaje: ViajeRF | null;
  kmIda: number; kmRetorno: number; kmTotal: number; kmCargados: number; kmVacios: number;
  ingresoIda: Decimal; ingresoRetorno: Decimal; combustible: Decimal; combustibleEstimado: Decimal; peajes: Decimal; viaticos: Decimal; comision: Decimal; otros: Decimal;
  costo: Decimal; resultado: Decimal; resultadoSinRegreso: Decimal; ingresoKm: Decimal | null; costoKm: Decimal | null; resultadoKm: Decimal | null;
  alerta: string | null;
}

/**
 * Una fila por circuito: la ida con su retorno (si es del período) o el regreso vacío. Resultado directo del
 * circuito = ingresos − (combustible + peajes + viáticos + comisión + otros directos). El combustible imputado al
 * viaje es real; el no imputado se estima con el $/km del tractor en el mes × km (incluido el regreso vacío).
 * Los costos fijos y la depreciación no se reparten por viaje (están en el estado de resultados del equipo).
 */
export function rentabilidadPorViaje(meses: MesFlota[], f: FiltrosRF = {}): FilaViaje[] {
  const todos = meses.flatMap((m) => m.viajes);
  const porId = new Map(todos.map((v) => [v.id, v]));
  const filas: FilaViaje[] = [];
  for (const v of todos) {
    if (v.idaId && porId.has(v.idaId)) continue; // va con su ida
    if (!cumpleViaje(v, f) || (f.camionId && v.camionId !== f.camionId) || (f.acopladoId && v.acopladoId !== f.acopladoId)) continue;
    const r = v.retornoId ? porId.get(v.retornoId) ?? null : null;
    const partes = [v, ...(r ? [r] : [])];
    const s = (k: "ingreso" | "comision" | "peajes" | "viaticos" | "otros" | "combustibleImputado", x: ViajeRF[] = partes) => x.reduce((a, p) => a.add(dec(p[k])), cero());
    const estimar = (p: ViajeRF, km: number) => (dec(p.combustibleImputado).gt(0) ? cero() : dec(p.costoKmCombustible).mul(km).toDecimalPlaces(2));
    const combEstIda = estimar(v, v.km), combEstRegreso = dec(v.costoKmCombustible).mul(v.kmVacioRegreso).toDecimalPlaces(2), combEstRet = r ? estimar(r, r.km) : cero();
    const combustibleEstimado = combEstIda.add(combEstRegreso).add(combEstRet);
    const combustible = s("combustibleImputado").add(combustibleEstimado);
    const peajes = s("peajes"), viaticos = s("viaticos"), comision = s("comision"), otros = s("otros");
    const costo = combustible.add(peajes).add(viaticos).add(comision).add(otros);
    const ingresoIda = dec(v.ingreso), ingresoRetorno = r ? dec(r.ingreso) : cero();
    const resultado = ingresoIda.add(ingresoRetorno).sub(costo);
    const resultadoSinRegreso = resultado.add(combEstRegreso);
    const kmRetorno = r ? r.km : v.kmVacioRegreso;
    const kmTotal = v.km + kmRetorno;
    const kmCargados = v.kmCargados + (r?.kmCargados ?? 0);
    const porKm = (x: Decimal) => (kmTotal > 0 ? x.div(kmTotal).toDecimalPlaces(2) : null);
    let alerta: string | null = null;
    if (v.retorno === "VACIO" && resultado.lt(0) && resultadoSinRegreso.gte(0)) alerta = "El regreso vacío vuelve no rentable el viaje";
    else if (v.retorno === "VACIO" && resultado.lt(0)) alerta = "No rentable (con regreso vacío)";
    else if (resultado.lt(0)) alerta = "No rentable";
    filas.push({ viaje: v, retornoViaje: r, kmIda: v.km, kmRetorno, kmTotal, kmCargados, kmVacios: Math.max(0, kmTotal - kmCargados), ingresoIda, ingresoRetorno, combustible, combustibleEstimado, peajes, viaticos, comision, otros, costo, resultado, resultadoSinRegreso, ingresoKm: porKm(ingresoIda.add(ingresoRetorno)), costoKm: porKm(costo), resultadoKm: porKm(resultado), alerta });
  }
  return filas.sort((a, b) => a.viaje.fecha.localeCompare(b.viaje.fecha) || a.viaje.numero - b.viaje.numero);
}
