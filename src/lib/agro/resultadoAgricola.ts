// FB-262: estado de resultados agrícola por empresa, campo, campaña, cultivo y lote, con análisis de producción y de
// comercialización e indicadores. Usa el motor de estadoResultados.ts (una corrida por campaña) y arma:
//   - filas: cada movimiento imputado (campaña, campo y, si corresponde, lote / cultivo). Lo que es del campo entero
//     (arrendamiento de ha sin usar, gastos de la campaña, servicios sin lote…) se reparte entre sus cultivos por ha
//     sembradas solo para ver por cultivo o por lote, conservando el importe original y cómo se repartió.
//   - producción: toneladas y valor de cada cosecha, separando lo vendido con precio fijado (contratos), lo
//     comprometido a fijar, lo sin contrato (estos dos, a la cotización del día de la cosecha) y lo de precio a mano.
// Nunca se suma dos veces: cada movimiento está en una sola fila y cada tonelada en una sola parte.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { cargarTabla, enMoneda, type TablaCotizaciones } from "../cotizaciones";
import type { Importe } from "./arrendamiento";
import { estadoAgricola, GRUPO_LINEA, LINEAS_AGRO, repartir, sumaImportes, totalesLineas, type GrupoAgro, type ItemAgro, type LineaAgro, type SiembraInfo } from "./estadoResultados";

const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const cero = (): Importe => ({ ars: new Decimal(0), usd: new Decimal(0) });
export type Moneda = "ARS" | "USD";
export const val = (i: Importe, m: Moneda) => (m === "USD" ? i.usd : i.ars);

export interface Fila extends ItemAgro { ciclo: string; campoId: number | null; campo: string; grupo: GrupoAgro }
export type EstadoComercial = "VENDIDO" | "A_FIJAR" | "SIN_CONTRATO" | "MANUAL" | "SIN_PRECIO";
export const ESTADOS_COMERCIALES: Record<EstadoComercial, string> = {
  VENDIDO: "Vendido con precio fijado", A_FIJAR: "En contrato, a fijar", SIN_CONTRATO: "Sin vender (sin contrato)", MANUAL: "Precio cargado a mano", SIN_PRECIO: "Sin valorizar",
};
/** Una parte de una cosecha según cómo está comercializada (cada tonelada en una sola parte). */
export interface ParteProduccion { estado: EstadoComercial; tn: Decimal; valor: Importe; precioTn: Decimal | null; origenPrecio: string; contrato: string | null; contratoId: number | null; cotizacion: Decimal | null }
export interface Produccion { ciclo: string; siembra: SiembraInfo; tn: Decimal; valor: Importe; partes: ParteProduccion[] }

export interface Filtros { ciclos: string[]; campoId?: number | null; cultivo?: string | null; loteId?: number | null; rs?: number | null; hoy?: Date; ingreso?: "contratos" | "produccion" }

const fmt = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");
const fmtN = (v: Decimal, dec = 2) => v.toDecimalPlaces(dec).toNumber().toLocaleString("es-AR", { maximumFractionDigits: dec });

/** Partes de una cosecha (lo vendido a su precio, lo demás a la cotización del día de la cosecha). */
export function partesDeCosecha(k: SiembraInfo["cosechas"][number], tabla: TablaCotizaciones): ParteProduccion[] {
  const usd = (ars: Decimal) => (ars.isZero() ? new Decimal(0) : enMoneda(ars, k.fecha, "USD", tabla));
  if (k.origen === "MANUAL") return [{ estado: "MANUAL", tn: k.tn, valor: { ars: k.ingreso, usd: usd(k.ingreso) }, precioTn: k.precioTn, origenPrecio: "Precio cargado a mano en la cosecha", contrato: null, contratoId: null, cotizacion: null }];
  if (k.origen === "SIN_PRECIO" || !k.partes.length) return [{ estado: "SIN_PRECIO", tn: k.tn, valor: cero(), precioTn: null, origenPrecio: k.detalle ?? "Sin precio", contrato: null, contratoId: null, cotizacion: null }];
  const cotTxt = k.cot ? `cotización del ${k.cotFecha ? fmt(k.cotFecha) : "día"} ($ ${fmtN(k.cot)}/t)` : "sin cotización";
  // El valor de la cosecha es tn × precio promedio redondeado (como lo guarda la valorización): el redondeo va a la última parte
  const partes = k.partes.map((p): ParteProduccion => {
    const ars = p.precio ? r2(p.tn.mul(p.precio)) : new Decimal(0);
    const estado: EstadoComercial = !p.precio ? "SIN_PRECIO" : p.origen === "PONDERADO" ? "VENDIDO" : p.contratoId === null ? "SIN_CONTRATO" : p.fijo ? "VENDIDO" : "A_FIJAR"; // FB-281 / FB-291
    const origen = p.origen === "LIQUIDACION" ? `Liquidación del contrato ${p.numero}` : p.origen === "ENTREGA" ? `Entregado al contrato ${p.numero} (valorizado con las fijaciones)`
      : p.origen === "PONDERADO" ? `Entregado sin liquidar${p.contratoId ? ` (contrato ${p.numero}, a fijar)` : " (pendiente de aplicar a un contrato)"}: precio promedio ponderado de los contratos ($ ${fmtN(p.precio!)}/t)` : `Precio fijado en el contrato ${p.numero}`;
    return { estado, tn: p.tn, valor: { ars, usd: usd(ars) }, precioTn: p.precio, origenPrecio: estado === "VENDIDO" ? origen : `${estado === "A_FIJAR" ? `Contrato ${p.numero} a fijar: ` : ""}${cotTxt}`, contrato: p.numero, contratoId: p.contratoId, cotizacion: k.cot };
  });
  const dif = k.ingreso.sub(partes.reduce((a, p) => a.add(p.valor.ars), new Decimal(0)));
  const conPrecio = partes.filter((p) => p.estado !== "SIN_PRECIO");
  if (!dif.isZero() && conPrecio.length) { const u = conPrecio[conPrecio.length - 1]; u.valor = { ars: u.valor.ars.add(dif), usd: usd(u.valor.ars.add(dif)) }; }
  return partes;
}

/** Corre el estado de resultados de cada campaña y arma filas y producción (sin filtros de campo / cultivo / lote). */
export async function cargarResultadoAgricola(f: Filtros) {
  const tabla = await cargarTabla();
  const estados = [];
  for (const c of f.ciclos) estados.push(await estadoAgricola(c, { rs: f.rs, hoy: f.hoy, ingreso: f.ingreso }));
  const filas: Fila[] = [];
  const produccion: Produccion[] = [];
  const avisos: string[] = [];
  for (const e of estados) {
    for (const c of e.campos) {
      for (const [k] of LINEAS_AGRO) for (const i of c.lineas[k].items) filas.push({ ...i, ciclo: e.ciclo, campoId: c.campoId, campo: c.campo, grupo: GRUPO_LINEA[k] });
      avisos.push(...c.avisos.map((a) => `${e.ciclo} · ${c.campo}: ${a}`));
    }
    for (const i of e.sinImputar.items) filas.push({ ...i, ciclo: e.ciclo, campoId: null, campo: "Sin imputar a un campo", grupo: GRUPO_LINEA[i.linea], siembraId: null });
    for (const s of e.siembras) {
      const partes = s.cosechas.flatMap((k) => partesDeCosecha(k, tabla));
      produccion.push({ ciclo: e.ciclo, siembra: s, tn: s.cosechas.reduce((a, k) => a.add(k.tn), new Decimal(0)), valor: sumaImportes(partes.map((p) => p.valor)), partes });
    }
  }
  const cierres = await prisma.cierreAgricola.findMany({ where: { ciclo: { in: f.ciclos }, reabiertoEn: null } });
  return { estados, filas, produccion, avisos, cierres, tabla };
}
export type ResultadoAgricola = Awaited<ReturnType<typeof cargarResultadoAgricola>>;

/**
 * Lo que es del campo entero (sin lote / cultivo) se reparte entre las siembras de ese campo y campaña por ha
 * sembradas, para poder ver el resultado por cultivo y por lote. Si el campo no tiene siembras, queda «Sin cultivo».
 */
export function imputarACultivos(filas: Fila[], produccion: Produccion[], tabla: TablaCotizaciones): Fila[] {
  const res: Fila[] = [];
  for (const f of filas) {
    if (f.siembraId || f.campoId === null) { res.push(f); continue; }
    const ss = produccion.filter((p) => p.ciclo === f.ciclo && p.siembra.campoId === f.campoId).map((p) => p.siembra);
    const partes = repartir(f.ars, ss.map((s) => ({ clave: s, peso: s.ha })));
    if (!partes.length) { res.push({ ...f, cultivo: "Sin cultivo", lote: "Sin lote" }); continue; }
    const haT = ss.reduce((a, s) => a.add(s.ha), new Decimal(0));
    for (const p of partes) {
      const usd = f.usd === null ? null : f.ars.isZero() ? new Decimal(0) : f.fecha ? enMoneda(p.importe, f.fecha, "USD", tabla) : r2(f.usd.mul(p.importe).div(f.ars));
      res.push({ ...f, ars: p.importe, usd, siembraId: p.clave.siembraId, loteId: p.clave.loteId, lote: p.clave.lote, cultivo: p.clave.cultivo, original: f.original ?? f.ars, reparto: `${f.reparto ? `${f.reparto} · ` : ""}del campo, por ha sembradas: ${p.clave.ha.toString()} de ${haT.toString()} ha (${p.pct.toDecimalPlaces(1).toString()} %)` });
    }
  }
  return res;
}

/** Filtra filas y producción por campo / cultivo / lote (con cultivo o lote, las filas tienen que estar imputadas). */
export function filtrar(filas: Fila[], produccion: Produccion[], f: Pick<Filtros, "campoId" | "cultivo" | "loteId">) {
  const okF = (x: Fila) => (!f.campoId || x.campoId === f.campoId) && (!f.cultivo || x.cultivo === f.cultivo) && (!f.loteId || x.loteId === f.loteId);
  const okP = (p: Produccion) => (!f.campoId || p.siembra.campoId === f.campoId) && (!f.cultivo || p.siembra.cultivo === f.cultivo) && (!f.loteId || p.siembra.loteId === f.loteId);
  return { filas: filas.filter(okF), produccion: produccion.filter(okP) };
}

export interface Grupo {
  clave: string; nombre: string; detalle?: string; ciclo?: string; campoId?: number | null; siembraId?: number | null;
  lineas: Record<LineaAgro, Importe>; ingresos: Importe; directos: Importe; indirectos: Importe; costos: Importe; resultado: Importe;
  ha: Decimal; tn: Decimal; valorProduccion: Importe; partes: Record<EstadoComercial, { tn: Decimal; valor: Importe }>; filas: number;
}
export type Dimension = "empresa" | "campo" | "ciclo" | "cultivo" | "lote";

export function claveDe(dim: Dimension, x: { ciclo: string; campoId: number | null; campo: string; cultivo?: string | null; siembraId?: number | null; lote?: string | null }): { clave: string; nombre: string; detalle?: string } {
  switch (dim) {
    case "empresa": return { clave: "empresa", nombre: "Empresa" };
    case "ciclo": return { clave: x.ciclo, nombre: x.ciclo };
    case "campo": return { clave: String(x.campoId ?? "sin"), nombre: x.campo };
    case "cultivo": return { clave: x.cultivo ?? "Sin cultivo", nombre: x.cultivo ?? "Sin cultivo" };
    case "lote": return x.siembraId ? { clave: `s${x.siembraId}`, nombre: `${x.campo} · lote ${x.lote ?? "?"}`, detalle: `${x.cultivo ?? ""} ${x.ciclo}` } : { clave: `c${x.campoId ?? "sin"}-${x.ciclo}`, nombre: `${x.campo}${x.campoId ? " · sin lote" : ""}`, detalle: x.ciclo };
  }
}

/** Agrupa filas y producción por una dimensión, con los totales de cada grupo. */
export function agrupar(filas: Fila[], produccion: Produccion[], dim: Dimension): Grupo[] {
  const m = new Map<string, Grupo & { _l: Map<LineaAgro, Importe[]> }>();
  const nuevo = (k: { clave: string; nombre: string; detalle?: string }, extra: Partial<Grupo>) => {
    if (!m.has(k.clave)) m.set(k.clave, { ...k, ...extra, lineas: {} as Grupo["lineas"], ingresos: cero(), directos: cero(), indirectos: cero(), costos: cero(), resultado: cero(), ha: new Decimal(0), tn: new Decimal(0), valorProduccion: cero(), partes: Object.fromEntries(Object.keys(ESTADOS_COMERCIALES).map((e) => [e, { tn: new Decimal(0), valor: cero() }])) as Grupo["partes"], filas: 0, _l: new Map() });
    return m.get(k.clave)!;
  };
  for (const f of filas) {
    const g = nuevo(claveDe(dim, f), { ciclo: f.ciclo, campoId: f.campoId, siembraId: f.siembraId });
    const l = g._l.get(f.linea) ?? []; l.push(f); g._l.set(f.linea, l); g.filas++;
  }
  for (const p of produccion) {
    const g = nuevo(claveDe(dim, { ...p.siembra, ciclo: p.ciclo }), { ciclo: p.ciclo, campoId: p.siembra.campoId, siembraId: p.siembra.siembraId });
    g.ha = g.ha.add(p.siembra.ha); g.tn = g.tn.add(p.tn); g.valorProduccion = sumaImportes([g.valorProduccion, p.valor]);
    for (const x of p.partes) { const e = g.partes[x.estado]; e.tn = e.tn.add(x.tn); e.valor = sumaImportes([e.valor, x.valor]); }
  }
  return [...m.values()].map(({ _l, ...g }) => {
    const lineas = Object.fromEntries(LINEAS_AGRO.map(([k]) => [k, sumaImportes(_l.get(k) ?? [])])) as Grupo["lineas"];
    return { ...g, lineas, ...totalesLineas(lineas) };
  });
}

/** Indicadores de un grupo (null = no disponible: falta el dato para calcularlo). */
export function indicadores(g: Pick<Grupo, "ingresos" | "costos" | "resultado" | "ha" | "tn" | "valorProduccion" | "partes">, m: Moneda) {
  const div = (a: Decimal | null, b: Decimal | null) => (a === null || b === null || b.isZero() ? null : a.div(b));
  const ha = g.ha.gt(0) ? g.ha : null, tn = g.tn.gt(0) ? g.tn : null;
  const ingresos = val(g.ingresos, m), costos = val(g.costos, m), resultado = val(g.resultado, m);
  const vendido = g.partes.VENDIDO;
  const precioProm = div(val(g.valorProduccion, m), tn);
  const costoHa = div(costos, ha);
  return {
    ingresoHa: div(ingresos, ha), costoHa, resultadoHa: div(resultado, ha),
    rendimiento: div(tn, ha), costoTn: div(costos, tn),
    precioPromedio: precioProm,
    precioVenta: div(val(vendido.valor, m), vendido.tn.gt(0) ? vendido.tn : null),
    margen: ingresos === null || ingresos.isZero() || resultado === null ? null : resultado.div(ingresos).mul(100),
    // Punto de equilibrio: rinde que cubre los costos al precio promedio, y precio que los cubre con lo producido
    rindeEquilibrio: div(costoHa, precioProm), precioEquilibrio: div(costos, tn),
    tnSinVender: tn ? g.partes.A_FIJAR.tn.add(g.partes.SIN_CONTRATO.tn) : null,
    tnVendidas: vendido.tn,
  };
}
export type Indicadores = ReturnType<typeof indicadores>;
export const NOMBRES_INDICADORES: [keyof Indicadores, string, "dinero" | "dineroTn" | "tn" | "tnHa" | "pct"][] = [
  ["ingresoHa", "Ingreso por ha", "dinero"], ["costoHa", "Costo por ha", "dinero"], ["resultadoHa", "Resultado por ha", "dinero"],
  ["rendimiento", "Rendimiento (t/ha)", "tnHa"], ["costoTn", "Costo por tonelada", "dineroTn"], ["precioPromedio", "Precio promedio de la producción ($/t)", "dineroTn"],
  ["precioVenta", "Precio promedio de venta ($/t)", "dineroTn"], ["margen", "Margen sobre ingresos (%)", "pct"],
  ["rindeEquilibrio", "Punto de equilibrio: rinde (t/ha)", "tnHa"], ["precioEquilibrio", "Punto de equilibrio: precio ($/t)", "dineroTn"],
  ["tnVendidas", "Toneladas vendidas (precio fijado)", "tn"], ["tnSinVender", "Toneladas pendientes de venta", "tn"],
];

/** Análisis de comercialización de un grupo: lo vendido, a qué precio, contra la cotización del día de la cosecha. */
export function comercializacion(g: Grupo, produccion: Produccion[], m: Moneda) {
  const vendidas = produccion.flatMap((p) => p.partes.filter((x) => x.estado === "VENDIDO"));
  // Lo que valían esas toneladas a la cotización del día de su cosecha (para ver cuánto sumó vender a ese precio)
  const aCotizacion = vendidas.reduce((a, x) => (a === null || x.cotizacion === null ? null : a.add(x.tn.mul(x.cotizacion))), new Decimal(0) as Decimal | null);
  const ingresosVenta = g.partes.VENDIDO.valor;
  const gastosComprador = g.lineas.comercializacion, descuentoFactor = g.lineas.descuentoFactor, fletes = g.lineas.flete, acondicionamiento = g.lineas.planta; // FB-426: y el factor
  const neto = { ars: r2(ingresosVenta.ars.sub(gastosComprador.ars).sub(descuentoFactor.ars).sub(fletes.ars).sub(acondicionamiento.ars)), usd: [ingresosVenta, gastosComprador, descuentoFactor, fletes, acondicionamiento].some((x) => x.usd === null) ? null : r2(ingresosVenta.usd!.sub(gastosComprador.usd!).sub(descuentoFactor.usd!).sub(fletes.usd!).sub(acondicionamiento.usd!)) };
  return {
    tnProducidas: g.tn, tnVendidas: g.partes.VENDIDO.tn, tnAFijar: g.partes.A_FIJAR.tn, tnSinContrato: g.partes.SIN_CONTRATO.tn, tnManual: g.partes.MANUAL.tn, tnSinPrecio: g.partes.SIN_PRECIO.tn,
    ingresosVenta, precioPonderado: g.partes.VENDIDO.tn.gt(0) && val(ingresosVenta, m) !== null ? val(ingresosVenta, m)!.div(g.partes.VENDIDO.tn) : null,
    diferenciaCotizacion: m === "ARS" && aCotizacion !== null && vendidas.length ? r2(ingresosVenta.ars.sub(aCotizacion)) : null,
    gastosComprador, descuentoFactor, fletes, acondicionamiento, neto,
    pendienteValor: sumaImportes([g.partes.A_FIJAR.valor, g.partes.SIN_CONTRATO.valor]),
  };
}

/** Resumen que se guarda al cerrar una campaña (para mostrar después los ajustes posteriores al cierre). */
export function resumenCierre(g: Grupo) {
  return {
    lineas: Object.fromEntries(LINEAS_AGRO.map(([k]) => [k, g.lineas[k].ars.toString()])),
    ingresos: g.ingresos.ars.toString(), costos: g.costos.ars.toString(), resultado: g.resultado.ars.toString(), ha: g.ha.toString(), tn: g.tn.toString(),
  };
}
export type ResumenCierre = ReturnType<typeof resumenCierre>;
/** Diferencias entre lo guardado al cerrar y lo actual (por línea): son los ajustes posteriores al cierre. */
export function ajustesPosteriores(guardado: ResumenCierre, actual: Grupo) {
  const difs = LINEAS_AGRO.map(([k]) => ({ linea: k as LineaAgro, alCierre: new Decimal(guardado.lineas[k] ?? 0), actual: actual.lineas[k].ars })).map((x) => ({ ...x, diferencia: r2(x.actual.sub(x.alCierre)) })).filter((x) => !x.diferencia.isZero());
  return { difs, resultadoAlCierre: new Decimal(guardado.resultado), resultadoActual: actual.resultado.ars, diferencia: r2(actual.resultado.ars.sub(new Decimal(guardado.resultado))) };
}
