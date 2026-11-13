// Cotizaciones diarias (FB-080): dólar venta oficial (Banco Nación), precios pizarra de Rosario ($/t) y carne ($/kg).
// Para convertir un movimiento se usa la cotización de SU día o, si ese día no hubo (fin de semana, feriado), la del
// último día hábil anterior. Se traen de internet (dólar: api.argentinadatos.com; pizarra: Cámara Arbitral de Cereales
// de la Bolsa de Comercio de Rosario) o se cargan a mano; lo cargado a mano nunca se pisa con lo traído.
import { Decimal } from "decimal.js";
import { prisma } from "./db";

export const TIPOS_COTIZACION = {
  DOLAR: { etiqueta: "Dólar venta (Banco Nación)", unidad: "$ por USD" },
  DOLAR_DIVISA: { etiqueta: "Dólar divisa venta (Banco Nación)", unidad: "$ por USD" }, // FB-173/177: servicios de planta
  DOLAR_BCRA: { etiqueta: "Dólar mayorista BCRA (Com. A 3500)", unidad: "$ por USD" }, // FB-177: respaldo para planta
  SOJA: { etiqueta: "Soja (pizarra Rosario)", unidad: "$ por tonelada" },
  MAIZ: { etiqueta: "Maíz (pizarra Rosario)", unidad: "$ por tonelada" },
  TRIGO: { etiqueta: "Trigo (pizarra Rosario)", unidad: "$ por tonelada" },
  GIRASOL: { etiqueta: "Girasol (pizarra Rosario)", unidad: "$ por tonelada" },
  SORGO: { etiqueta: "Sorgo (pizarra Rosario)", unidad: "$ por tonelada" },
  CARNE: { etiqueta: "Índice novillo (MAG, del mes)", unidad: "$ por kg" }, // FB-191: se guarda con fecha del último día del mes
} as const;
export type TipoCotizacion = keyof typeof TIPOS_COTIZACION;
export const GRANOS = ["SOJA", "MAIZ", "TRIGO", "GIRASOL", "SORGO"] as const;
export type Grano = (typeof GRANOS)[number];
export const NOMBRE_GRANO: Record<Grano, string> = { SOJA: "Soja", MAIZ: "Maíz", TRIGO: "Trigo", GIRASOL: "Girasol", SORGO: "Sorgo" };
export const esTipoCotizacion = (t: string): t is TipoCotizacion => t in TIPOS_COTIZACION;

/** Días máximos hacia atrás para aceptar una cotización al registrar un movimiento (más que un fin de semana largo). */
export const MAX_DIAS_ATRAS = 10;
const DIA = 86400000;
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Fecha sin hora (UTC) a partir de Date o "aaaa-mm-dd". */
export function dia(v: Date | string): Date {
  const d = typeof v === "string" ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : v;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export interface ValorCotizacion { valor: Decimal; fecha: Date }

/** Tabla en memoria de cotizaciones (para convertir muchos movimientos sin una consulta por cada uno). */
export class TablaCotizaciones {
  private porTipo = new Map<string, { t: number; v: Decimal }[]>();
  constructor(filas: { tipo: string; fecha: Date; valor: Decimal.Value | { toString(): string } }[]) {
    for (const f of filas) {
      const lista = this.porTipo.get(f.tipo) ?? [];
      lista.push({ t: dia(f.fecha).getTime(), v: new Decimal(f.valor.toString()) });
      this.porTipo.set(f.tipo, lista);
    }
    for (const l of this.porTipo.values()) l.sort((a, b) => a.t - b.t);
  }
  /** Cotización del día o del último día anterior con cotización (null si no hay ninguna anterior). */
  al(tipo: string, fecha: Date | string): ValorCotizacion | null {
    const l = this.porTipo.get(tipo);
    if (!l?.length) return null;
    const t = dia(fecha).getTime();
    let lo = 0, hi = l.length - 1, res = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (l[m].t <= t) { res = m; lo = m + 1; } else hi = m - 1; }
    return res < 0 ? null : { valor: l[res].v, fecha: new Date(l[res].t) };
  }
  /** Como «al», pero exige que la cotización no tenga más de MAX_DIAS_ATRAS días (para registrar un movimiento). */
  exacta(tipo: string, fecha: Date | string): ValorCotizacion | { error: string } {
    const c = this.al(tipo, fecha);
    const f = dia(fecha);
    const nombre = esTipoCotizacion(tipo) ? TIPOS_COTIZACION[tipo].etiqueta : tipo;
    if (!c) return { error: `No hay cotización de ${nombre} para el ${fmt(f)}: cargala en Agricultura → Cotizaciones` };
    // FB-191: el índice novillo es mensual (fecha del último día del mes): vale hasta dos meses
    if (f.getTime() - c.fecha.getTime() > (tipo === "CARNE" ? 62 : MAX_DIAS_ATRAS) * DIA) return { error: `La última cotización de ${nombre} antes del ${fmt(f)} es del ${fmt(c.fecha)}: cargá la de ese día en Agricultura → Cotizaciones` };
    return c;
  }
  ultima(tipo: string): ValorCotizacion | null {
    const l = this.porTipo.get(tipo);
    return l?.length ? { valor: l[l.length - 1].v, fecha: new Date(l[l.length - 1].t) } : null;
  }
}
const fmt = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

export async function cargarTabla(tipos?: string[]): Promise<TablaCotizaciones> {
  const filas = await prisma.cotizacion.findMany({ where: tipos ? { tipo: { in: tipos } } : {}, select: { tipo: true, fecha: true, valor: true } });
  return new TablaCotizaciones(filas);
}

export type Moneda = "ARS" | "USD";
/** Pasa un importe en pesos a la moneda pedida con el dólar de esa fecha (null si no hay cotización). */
export function enMoneda(ars: Decimal.Value, fecha: Date | string, moneda: Moneda, tabla: TablaCotizaciones): Decimal | null {
  if (moneda === "ARS") return new Decimal(ars);
  const d = tabla.al("DOLAR", fecha);
  return d && d.valor.gt(0) ? r2(new Decimal(ars).div(d.valor)) : null;
}

export type FormaArrendamiento = "MONTO_HA" | "GRANO_HA" | "CARNE_HA";
export const FORMAS_ARRENDAMIENTO: Record<FormaArrendamiento, string> = { MONTO_HA: "Monto por ha", GRANO_HA: "Grano por ha (quintales)", CARNE_HA: "Kilos de carne por ha" };

export interface Valuacion { precioUnitario: Decimal | null; cotizacionDolar: Decimal; importeArs: Decimal; importeUsd: Decimal; fechaDolar: Date; fechaPrecio: Date | null }

/**
 * Valúa una cantidad del contrato en pesos y dólares a una fecha:
 * monto (en su moneda), quintales de grano (× pizarra $/t ÷ 10) o kg de carne (× $/kg).
 * exacta = true exige cotizaciones del día o de pocos días antes (pagos); false usa la última disponible (estimaciones).
 */
export function valuar(
  c: { forma: string; cantidad: Decimal.Value; moneda?: string | null; grano?: string | null },
  fecha: Date | string, tabla: TablaCotizaciones, exacta: boolean,
): Valuacion | { error: string } {
  const buscar = (tipo: string) => (exacta ? tabla.exacta(tipo, fecha) : tabla.al(tipo, fecha) ?? { error: `No hay ninguna cotización de ${esTipoCotizacion(tipo) ? TIPOS_COTIZACION[tipo].etiqueta : tipo} cargada` });
  const dolar = buscar("DOLAR");
  if ("error" in dolar) return dolar;
  const cant = new Decimal(c.cantidad);
  let ars: Decimal, usd: Decimal, precio: Decimal | null = null, fechaPrecio: Date | null = null;
  if (c.forma === "MONTO_HA") {
    if (c.moneda === "USD") { usd = r2(cant); ars = r2(cant.mul(dolar.valor)); }
    else { ars = r2(cant); usd = r2(cant.div(dolar.valor)); }
  } else if (c.forma === "GRANO_HA" || c.forma === "CARNE_HA") {
    const tipo = c.forma === "CARNE_HA" ? "CARNE" : c.grano ?? "";
    if (!esTipoCotizacion(tipo)) return { error: "Falta el grano del arrendamiento" };
    const p = buscar(tipo);
    if ("error" in p) return p;
    precio = p.valor; fechaPrecio = p.fecha;
    // Quintal = 100 kg = 0,1 t (la pizarra es por tonelada); la carne es por kg
    ars = r2(c.forma === "GRANO_HA" ? cant.mul(p.valor).div(10) : cant.mul(p.valor));
    usd = r2(ars.div(dolar.valor));
  } else return { error: "Forma de arrendamiento inválida" };
  return { precioUnitario: precio, cotizacionDolar: dolar.valor, importeArs: ars, importeUsd: usd, fechaDolar: dolar.fecha, fechaPrecio };
}

// ───────────────────────── Traer de internet ─────────────────────────

export const FUENTE_DOLAR = "https://api.argentinadatos.com/v1/cotizaciones/dolares/oficial";
export const FUENTE_PIZARRA = "https://www.cac.bcr.com.ar/es/precios-de-pizarra";
export const FUENTE_DIVISA = "https://www.bna.com.ar/Personas";
/** FB-191: Índice Novillo del Mercado Agroganadero (Cañuelas). Se toma el del mes (fila «Totales»). */
export const FUENTE_NOVILLO = "https://www.mercadoagroganadero.com.ar/dll/hacienda2.dll/haciinfo000013";

/**
 * FB-191: lee la tabla del Índice Novillo del MAG: una fila por día (fecha, cabezas, importe, índice) y «Totales» al
 * final, cuyo índice (3 decimales, ej. 4.186,564) es el del mes. Devuelve ese valor con fecha del último día del mes
 * de la tabla (el mes de la última fecha que aparece). Si la página cambia y no se encuentra, error (se carga a mano).
 */
export function interpretarIndiceNovillo(html: string): { fecha: Date; valor: Decimal } {
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const fechas = [...texto.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map((m) => Date.UTC(+m[3], +m[2] - 1, +m[1])).filter((t) => !Number.isNaN(t));
  if (!fechas.length) throw new Error("no se encontraron las fechas en la tabla del índice novillo");
  const ultima = new Date(Math.max(...fechas));
  const i = texto.search(/\bTotales\b/i);
  if (i < 0) throw new Error("no se encontró la fila «Totales» del índice novillo");
  const tramo = texto.slice(i, i + 300);
  const m = /\b\d{1,3}(?:\.\d{3})*,\d{3}\b/.exec(tramo); // el índice tiene 3 decimales (el importe, 2)
  if (!m) throw new Error("no se encontró el índice del mes en «Totales»");
  const valor = new Decimal(m[0].replace(/\./g, "").replace(",", "."));
  if (valor.lte(0) || valor.gt(1e6)) throw new Error("índice novillo fuera de rango");
  return { fecha: new Date(Date.UTC(ultima.getUTCFullYear(), ultima.getUTCMonth() + 1, 0)), valor };
}

/**
 * FB-173: dólar DIVISA venta del día de la página del Banco Nación (solapa «Divisas»): fecha de la cotización y valor
 * de venta del «Dolar U.S.A». Si la página cambia y no se encuentra, da error y no se guarda nada (se carga a mano).
 */
export function interpretarDivisaBna(html: string): { fecha: Date; valor: Decimal } {
  const i = html.search(/id=["']divisas["']/i);
  if (i < 0) throw new Error("no se encontró la tabla de divisas en la página");
  const tramo = html.slice(i, i + 6000).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const mf = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(tramo);
  const md = /D[oó]lar\s+U\.?\s*S\.?\s*A\.?\s+([\d.]+,\d+|\d+(?:\.\d+)?)\s+([\d.]+,\d+|\d+(?:\.\d+)?)/i.exec(tramo);
  if (!mf || !md) throw new Error("no se encontró el dólar en la tabla de divisas");
  const num = (t: string) => new Decimal(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  const valor = num(md[2]);
  if (valor.lte(0) || valor.gt(100000)) throw new Error("valor del dólar divisa fuera de rango");
  return { fecha: new Date(Date.UTC(Number(mf[3]), Number(mf[2]) - 1, Number(mf[1]))), valor };
}
/**
 * FB-177: histórico de cotizaciones del Banco Nación (Cotizador → Histórico, divisas) para completar los días que
 * falten (la página principal solo muestra el día). Toma cada fila «Dolar U.S.A  compra  venta  [fecha]»; si la fila
 * no trae fecha se usa la pedida.
 */
export const fuenteDivisaHistorica = (f: Date) => `https://www.bna.com.ar/Cotizador/HistoricoPrincipales?id=divisas&fecha=${f.getUTCDate()}%2F${f.getUTCMonth() + 1}%2F${f.getUTCFullYear()}&filtroEuro=0&filtroDolar=1`;
export function interpretarHistoricoBna(html: string, pedida: Date): { fecha: Date; valor: Decimal }[] {
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const num = (t: string) => new Decimal(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  const re = /D[oó]lar\s+U\.?\s*S\.?\s*A\.?\s+([\d.]+,\d+|\d+(?:\.\d+)?)\s+([\d.]+,\d+|\d+(?:\.\d+)?)(?:\s+(\d{1,2})\/(\d{1,2})\/(\d{4}))?/gi;
  const filas = new Map<number, { fecha: Date; valor: Decimal }>();
  for (const m of texto.matchAll(re)) {
    const fecha = m[5] ? new Date(Date.UTC(+m[5], +m[4] - 1, +m[3])) : pedida;
    const valor = num(m[2]);
    if (valor.gt(0) && valor.lte(100000) && fecha.getTime() <= pedida.getTime()) filas.set(fecha.getTime(), { fecha, valor });
  }
  if (!filas.size) throw new Error("no se encontró el dólar en el histórico del Banco Nación");
  return [...filas.values()];
}

const DESDE_DOLAR = Date.UTC(2023, 0, 1);

/**
 * FB-177: dólar mayorista de referencia del Banco Central (Comunicación A 3500), con historial. API pública del BCRA
 * (variable 5). Se aceptan las dos formas de respuesta conocidas: { results: [{ fecha, valor }] } (v3) y
 * { results: [{ idVariable, detalle: [{ fecha, valor }] }] } (v4).
 */
export const ID_A3500 = 5;
export const fuenteBcra = (version: "v4.0" | "v3.0", desde: string, hasta: string) => `https://api.bcra.gob.ar/estadisticas/${version}/monetarias/${ID_A3500}?desde=${desde}&hasta=${hasta}&limit=3000`;
/** Respaldo si la API del BCRA no responde: dólar mayorista (misma forma que el oficial). */
export const FUENTE_MAYORISTA = "https://api.argentinadatos.com/v1/cotizaciones/dolares/mayorista";

export function interpretarBcra(json: unknown): { fecha: Date; valor: Decimal }[] {
  const res = (json as { results?: unknown })?.results;
  if (!Array.isArray(res)) throw new Error("la respuesta del BCRA no tiene el formato esperado");
  const items: unknown[] = res.flatMap((r) => (Array.isArray((r as { detalle?: unknown })?.detalle) ? (r as { detalle: unknown[] }).detalle : [r]));
  const filas: { fecha: Date; valor: Decimal }[] = [];
  for (const x of items as { fecha?: unknown; valor?: unknown }[]) {
    const t = typeof x?.fecha === "string" ? x.fecha : "";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t) ?? /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
    if (!m) continue;
    const f = m[1].length === 4 ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    const v = Number(x.valor);
    if (!Number.isFinite(v) || v <= 0 || v > 100000) continue;
    filas.push({ fecha: f, valor: new Decimal(String(x.valor)) });
  }
  if (!filas.length) throw new Error("la respuesta del BCRA no trae cotizaciones");
  return filas;
}

/** Histórico del dólar oficial: [{ casa, compra, venta, fecha: "aaaa-mm-dd" }] → filas con el valor de venta. */
export function interpretarDolar(json: unknown): { fecha: Date; valor: Decimal }[] {
  if (!Array.isArray(json)) throw new Error("La respuesta del dólar no tiene el formato esperado");
  const filas: { fecha: Date; valor: Decimal }[] = [];
  for (const x of json as { fecha?: unknown; venta?: unknown }[]) {
    if (typeof x?.fecha !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(x.fecha)) continue;
    const v = Number(x.venta);
    if (!Number.isFinite(v) || v <= 0) continue;
    const f = dia(x.fecha);
    if (f.getTime() >= DESDE_DOLAR) filas.push({ fecha: f, valor: new Decimal(String(x.venta)) });
  }
  if (!filas.length) throw new Error("La respuesta del dólar no trae cotizaciones");
  return filas;
}

const NOMBRES_PIZARRA: Record<Grano, string> = { TRIGO: "trigo", MAIZ: "ma[ií]z", GIRASOL: "girasol", SOJA: "soja", SORGO: "sorgo" };
/** Precios pizarra de la página de la Cámara Arbitral de Rosario: fecha y $/t de cada grano (los «S/C» se omiten). */
export function interpretarPizarra(html: string): { fecha: Date | null; precios: Partial<Record<Grano, Decimal>> } {
  const texto = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#36;|&dollar;/g, "$")
    .replace(/\s+/g, " ");
  const iPizarra = texto.search(/pizarra/i);
  const desde = iPizarra < 0 ? texto : texto.slice(iPizarra);
  const mf = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(desde);
  const fecha = mf ? new Date(Date.UTC(Number(mf[3]), Number(mf[2]) - 1, Number(mf[1]))) : null;
  const precios: Partial<Record<Grano, Decimal>> = {};
  // El precio de cada grano está entre su nombre y el nombre del grano siguiente (si dice «S/C», no tiene precio)
  const todos = new RegExp(`\\b(${Object.values(NOMBRES_PIZARRA).join("|")})\\b`, "gi");
  for (const g of GRANOS) {
    const m = new RegExp(`\\b${NOMBRES_PIZARRA[g]}\\b`, "i").exec(desde);
    if (!m) continue;
    const resto = desde.slice(m.index + m[0].length);
    todos.lastIndex = 0;
    const siguiente = todos.exec(resto);
    const tramo = resto.slice(0, Math.min(siguiente ? siguiente.index : resto.length, 120));
    const p = /\$\s*([\d.]+(?:,\d+)?)/.exec(tramo);
    if (!p) continue;
    const v = new Decimal(p[1].replace(/\./g, "").replace(",", "."));
    if (v.gt(1000)) precios[g] = v; // un precio por tonelada razonable (descarta números sueltos)
  }
  return { fecha, precios };
}

async function guardar(tipo: string, filas: { fecha: Date; valor: Decimal }[], fuente: string) {
  // Lo cargado a mano nunca se pisa; lo traído de internet se actualiza si cambió
  const existentes = await prisma.cotizacion.findMany({ where: { tipo, fecha: { in: filas.map((f) => f.fecha) } } });
  const porFecha = new Map(existentes.map((e) => [e.fecha.getTime(), e]));
  let nuevos = 0;
  const nuevas = filas.filter((f) => !porFecha.has(f.fecha.getTime()));
  if (nuevas.length) nuevos = (await prisma.cotizacion.createMany({ data: nuevas.map((f) => ({ tipo, fecha: f.fecha, valor: f.valor.toString(), fuente })), skipDuplicates: true })).count;
  for (const f of filas) {
    const e = porFecha.get(f.fecha.getTime());
    if (e && e.fuente !== "MANUAL" && !new Decimal(e.valor.toString()).eq(f.valor)) await prisma.cotizacion.update({ where: { id: e.id }, data: { valor: f.valor.toString(), fuente } });
  }
  return nuevos;
}

async function bajar(url: string, tipo: "json" | "texto") {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "Mozilla/5.0 (ERP Campo Fertil)", Accept: tipo === "json" ? "application/json" : "text/html" }, cache: "no-store" });
  if (!r.ok) throw new Error(`respondió ${r.status}`);
  return tipo === "json" ? r.json() : r.text();
}

export interface ResultadoActualizacion { fecha: string; dolar: string; pizarra: string; divisa?: string; bcra?: string; carne?: string }
const CLAVE_ULTIMA = "cotizaciones.ultima_actualizacion";

/** Trae dólar y pizarra. Sin «forzar», no vuelve a intentar si ya se intentó en las últimas 6 horas. */
export async function actualizarCotizaciones(forzar = false): Promise<ResultadoActualizacion | null> {
  const prev = await prisma.parametro.findUnique({ where: { clave: CLAVE_ULTIMA } });
  if (!forzar && prev) {
    const ant = leerResultado(prev.valor);
    if (ant && Date.now() - new Date(ant.fecha).getTime() < 6 * 3600000) return null;
  }
  const res: ResultadoActualizacion = { fecha: new Date().toISOString(), dolar: "", pizarra: "", divisa: "", bcra: "", carne: "" };
  // FB-191: índice novillo del mes (MAG)
  try {
    const k = interpretarIndiceNovillo(String(await bajar(FUENTE_NOVILLO, "texto")));
    const n = await guardar("CARNE", [k], "MAG");
    res.carne = `OK ${fmt(k.fecha)}: ${k.valor.toString()}${n ? "" : " (ya estaba)"}`;
  } catch (e) { res.carne = `No se pudo traer: ${(e as Error).message}`; }
  // FB-177: dólar BCRA A 3500, los últimos 120 días (completa solo los días que falten)
  {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const hasta = iso(new Date()), desde = iso(new Date(Date.now() - 120 * 86400000));
    const errores: string[] = [];
    for (const [url, fuente, leer] of [[fuenteBcra("v4.0", desde, hasta), "BCRA", interpretarBcra], [fuenteBcra("v3.0", desde, hasta), "BCRA", interpretarBcra], [FUENTE_MAYORISTA, "MAYORISTA", interpretarDolar]] as const) {
      try {
        const filas = leer(await bajar(url, "json")).filter((f) => iso(f.fecha) >= desde);
        const n = await guardar("DOLAR_BCRA", filas, fuente);
        const ult = filas.reduce((a, b) => (b.fecha > a.fecha ? b : a));
        res.bcra = `OK ${fmt(ult.fecha)}: ${ult.valor.toString()}${fuente === "BCRA" ? "" : " (respaldo: mayorista de argentinadatos)"}${n ? ` · ${n} día(s) nuevos` : ""}`;
        break;
      } catch (e) { errores.push((e as Error).message); }
    }
    if (!res.bcra) res.bcra = `No se pudo traer: ${errores.join("; ")}`;
  }
  try {
    const n = await guardar("DOLAR", interpretarDolar(await bajar(FUENTE_DOLAR, "json")), "BNA");
    res.dolar = `OK (${n} día(s) nuevos)`;
  } catch (e) { res.dolar = `No se pudo traer: ${(e as Error).message}`; }
  try {
    const d = interpretarDivisaBna(String(await bajar(FUENTE_DIVISA, "texto")));
    const n = await guardar("DOLAR_DIVISA", [d], "BNA");
    res.divisa = `OK ${fmt(d.fecha)}: ${d.valor.toString()}${n ? "" : " (ya estaba)"}`;
  } catch (e) { res.divisa = `No se pudo traer: ${(e as Error).message}`; }
  // FB-177: completar del histórico del Banco Nación los días hábiles de las últimas 2 semanas que falten
  try {
    const hoy = dia(new Date());
    const tiene = new Set((await prisma.cotizacion.findMany({ where: { tipo: "DOLAR_DIVISA", fecha: { gte: new Date(hoy.getTime() - 15 * 86400000) } }, select: { fecha: true } })).map((c) => c.fecha.getTime()));
    let completados = 0, fallas = 0;
    for (let i = 1; i <= 14 && fallas < 3; i++) {
      const f = new Date(hoy.getTime() - i * 86400000);
      if ([0, 6].includes(f.getUTCDay()) || tiene.has(f.getTime())) continue;
      try {
        const filas = interpretarHistoricoBna(String(await bajar(fuenteDivisaHistorica(f), "texto")), f);
        completados += await guardar("DOLAR_DIVISA", filas, "BNA");
        for (const x of filas) tiene.add(x.fecha.getTime());
      } catch { fallas++; }
    }
    if (completados) res.divisa = `${res.divisa} · ${completados} día(s) anteriores completados`;
    if (fallas) res.divisa = `${res.divisa} · el histórico no respondió (${fallas})`;
  } catch { /* sin base o sin red: queda para el próximo intento */ }
  try {
    const p = interpretarPizarra(String(await bajar(FUENTE_PIZARRA, "texto")));
    const granos = Object.keys(p.precios) as Grano[];
    if (!granos.length) throw new Error("no se encontraron precios en la página");
    const f = p.fecha ?? dia(new Date());
    let n = 0;
    for (const g of granos) n += await guardar(g, [{ fecha: f, valor: p.precios[g]! }], "BCR");
    res.pizarra = `OK ${fmt(f)}: ${granos.map((g) => NOMBRE_GRANO[g]).join(", ")}${n ? "" : " (ya estaban)"}`;
  } catch (e) { res.pizarra = `No se pudo traer: ${(e as Error).message}`; }
  await prisma.parametro.upsert({
    where: { clave: CLAVE_ULTIMA },
    create: { clave: CLAVE_ULTIMA, nombre: "Última actualización de cotizaciones", valor: escribirResultado(res), descripcion: "Se completa sola al traer el dólar y la pizarra (FB-080)" },
    update: { valor: escribirResultado(res) },
  });
  return res;
}

export async function ultimaActualizacion(): Promise<ResultadoActualizacion | null> {
  const p = await prisma.parametro.findUnique({ where: { clave: CLAVE_ULTIMA } });
  return p ? leerResultado(p.valor) : null;
}

// Texto legible en Configuración → Parámetros: "aaaa-mm-ddThh:mm:ssZ | Dólar: … | Pizarra: …"
const escribirResultado = (r: ResultadoActualizacion) => `${r.fecha} | Dólar: ${r.dolar} | Pizarra: ${r.pizarra} | Divisa: ${r.divisa ?? ""} | BCRA: ${r.bcra ?? ""} | Novillo: ${r.carne ?? ""}`;
function leerResultado(v: string): ResultadoActualizacion | null {
  const [fecha, dolar, pizarra, divisa, bcra, carne] = v.split(" | ");
  return fecha && !Number.isNaN(new Date(fecha).getTime()) ? { fecha, dolar: (dolar ?? "").replace(/^Dólar: /, ""), pizarra: (pizarra ?? "").replace(/^Pizarra: /, ""), divisa: (divisa ?? "").replace(/^Divisa: /, ""), bcra: (bcra ?? "").replace(/^BCRA: /, ""), carne: (carne ?? "").replace(/^Novillo: /, "") } : null;
}
