// Cotizaciones diarias (FB-080): dólar venta oficial (Banco Nación), precios pizarra de Rosario ($/t) y carne ($/kg).
// Para convertir un movimiento se usa la cotización de SU día o, si ese día no hubo (fin de semana, feriado), la del
// último día hábil anterior. Se traen de internet (dólar: api.argentinadatos.com; pizarra: Cámara Arbitral de Cereales
// de la Bolsa de Comercio de Rosario) o se cargan a mano; lo cargado a mano nunca se pisa con lo traído.
import { Decimal } from "decimal.js";
import { prisma } from "./db";

export const TIPOS_COTIZACION = {
  DOLAR: { etiqueta: "Dólar venta (Banco Nación)", unidad: "$ por USD" },
  DOLAR_DIVISA: { etiqueta: "Dólar divisa venta (Banco Nación)", unidad: "$ por USD" }, // FB-173/177: servicios de planta
  DOLAR_DIVISA_COMPRA: { etiqueta: "Dólar divisa compra (Banco Nación)", unidad: "$ por USD" }, // FB-425: liquidaciones de los compradores
  SOJA: { etiqueta: "Soja (pizarra Rosario)", unidad: "$ por tonelada" },
  MAIZ: { etiqueta: "Maíz (pizarra Rosario)", unidad: "$ por tonelada" },
  TRIGO: { etiqueta: "Trigo (pizarra Rosario)", unidad: "$ por tonelada" },
  GIRASOL: { etiqueta: "Girasol (pizarra Rosario)", unidad: "$ por tonelada" },
  SORGO: { etiqueta: "Sorgo (pizarra Rosario)", unidad: "$ por tonelada" },
  CARNE_DIA: { etiqueta: "Índice novillo del día (MAG)", unidad: "$ por kg" }, // FB-224: el de cada día de remate (referencia)
  CARNE: { etiqueta: "Índice novillo (MAG, del mes)", unidad: "$ por kg" }, // FB-191: se guarda con fecha del último día del mes
} as const;
export type TipoCotizacion = keyof typeof TIPOS_COTIZACION;
export const GRANOS = ["SOJA", "MAIZ", "TRIGO", "GIRASOL", "SORGO"] as const;
export type Grano = (typeof GRANOS)[number];
export const NOMBRE_GRANO: Record<Grano, string> = { SOJA: "Soja", MAIZ: "Maíz", TRIGO: "Trigo", GIRASOL: "Girasol", SORGO: "Sorgo" };
export const esTipoCotizacion = (t: string): t is TipoCotizacion => t in TIPOS_COTIZACION;

/**
 * FB-231: precio manual por tonelada de los cereales sin pizarra (colza, arroz…): una cotización por cereal
 * («PRECIO_<id del producto>»), que se carga a mano en Cotizaciones por fecha.
 */
export const tipoPrecioManual = (productoId: number) => `PRECIO_${productoId}`;
export const esTipoPrecioManual = (t: string) => /^PRECIO_\d+$/.test(t);
/** Grano de la pizarra que corresponde a un cultivo o producto (por el nombre: «Soja 1ra» → soja). */
export function granoDe(nombre: string): Grano | null {
  const n = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  return GRANOS.find((g) => n.startsWith(g)) ?? null;
}
/** Cereales (marcados «Es cereal») que no tienen pizarra: cada uno con su cotización de precio manual. */
export async function tiposPrecioManual(): Promise<{ tipo: string; productoId: number; etiqueta: string; unidad: string }[]> {
  const cs = await prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } });
  return cs.filter((c) => !granoDe(c.nombre)).map((c) => ({ tipo: tipoPrecioManual(c.id), productoId: c.id, etiqueta: `${c.nombre} (precio manual)`, unidad: "$ por tonelada" }));
}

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
/** FB-223: consulta de precios de días anteriores de la Cámara Arbitral (BCR): un cereal por consulta. */
export const PRODUCTO_BCR: Record<Grano, number> = { TRIGO: 8, MAIZ: 3, GIRASOL: 9, SOJA: 13, SORGO: 6 };
const isoDia = (f: Date) => f.toISOString().slice(0, 10);
export const fuentePizarraHistorica = (g: Grano, desde: Date, hasta: Date) =>
  `${FUENTE_PIZARRA}/consultas?product=${PRODUCTO_BCR[g]}&type=any&date_start=${isoDia(desde)}&date_end=${isoDia(hasta)}&year=&month=&period=day&op=Filtrar`;

/**
 * FB-223: la consulta trae los precios en los datos del gráfico de la página («app_prices» → «plot» → «data»: una
 * fila por día con «x» = fecha AAAA-MM-DD e «y» = $ por tonelada; pizarra o, si ese día no se fijó, el estimativo).
 */
export function interpretarPizarraHistorica(html: string): { fecha: Date; valor: Decimal }[] {
  const i = html.indexOf('"app_prices"');
  if (i < 0) throw new Error("no se encontraron los precios en la consulta de la Bolsa");
  const m = /"data":(\[[^\]]*\])/.exec(html.slice(i, i + 20000));
  if (!m) throw new Error("no se encontraron los precios en la consulta de la Bolsa");
  const filas = JSON.parse(m[1]) as { x?: string; y?: number | string | null }[];
  return filas.filter((f) => f.x && /^\d{4}-\d{2}-\d{2}$/.test(f.x) && f.y !== null && f.y !== undefined && Number(f.y) > 0)
    .map((f) => ({ fecha: new Date(`${f.x}T00:00:00Z`), valor: new Decimal(String(f.y)) }));
}

/** FB-223: pizarra de cada cereal en un rango de fechas (una consulta por cereal). */
export async function traerPizarraRango(desde: Date, hasta: Date): Promise<{ nuevos: number; textos: string[]; errores: string[] }> {
  let nuevos = 0; const textos: string[] = [], errores: string[] = [];
  const r = await Promise.allSettled(GRANOS.map(async (g) => {
    const filas = interpretarPizarraHistorica(String(await bajar(fuentePizarraHistorica(g, desde, hasta), "texto")));
    return { g, n: filas.length ? await guardar(g, filas, "BCR") : 0, dias: filas.length };
  }));
  r.forEach((x, k) => {
    if (x.status === "fulfilled") { nuevos += x.value.n; textos.push(`${NOMBRE_GRANO[x.value.g]} ${x.value.dias} día(s)`); }
    else errores.push(`${NOMBRE_GRANO[GRANOS[k]]}: ${(x.reason as Error)?.message ?? x.reason}`);
  });
  return { nuevos, textos, errores };
}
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
  if (!m && /\bNAN\b/i.test(tramo.slice(0, 80))) throw new Error("todavía sin índice en ese período (el mercado no cerró)");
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
/** Como el buscador de la página (pedido «ajax»): devuelve solo la tabla */
const AJAX = { "X-Requested-With": "XMLHttpRequest" };
// FB-199: la página del Banco Nación cambió: la moneda va en «idMoneda» (Dólar U.S.A = 55), como lo pide su buscador
export const fuenteDivisaHistorica = (f: Date) => `https://www.bna.com.ar/Cotizador/HistoricoPrincipales?id=divisas&fecha=${String(f.getUTCDate()).padStart(2, "0")}%2F${String(f.getUTCMonth() + 1).padStart(2, "0")}%2F${f.getUTCFullYear()}&idMoneda=55`;
export function interpretarHistoricoBna(html: string, pedida: Date, cual: "venta" | "compra" = "venta"): { fecha: Date; valor: Decimal }[] {
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const num = (t: string) => new Decimal(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  const re = /D[oó]lar\s+U\.?\s*S\.?\s*A\.?\s+([\d.]+,\d+|\d+(?:\.\d+)?)\s+([\d.]+,\d+|\d+(?:\.\d+)?)(?:\s+(\d{1,2})\/(\d{1,2})\/(\d{4}))?/gi;
  const filas = new Map<number, { fecha: Date; valor: Decimal }>();
  for (const m of texto.matchAll(re)) {
    const fecha = m[5] ? new Date(Date.UTC(+m[5], +m[4] - 1, +m[3])) : pedida;
    const valor = num(cual === "compra" ? m[1] : m[2]);
    if (valor.gt(0) && valor.lte(100000) && fecha.getTime() <= pedida.getTime()) filas.set(fecha.getTime(), { fecha, valor });
  }
  if (!filas.size) throw new Error("no se encontró el dólar en el histórico del Banco Nación");
  return [...filas.values()];
}

const DESDE_DOLAR = Date.UTC(2023, 0, 1);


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

async function bajar(url: string, tipo: "json" | "texto", extra: Record<string, string> = {}, cuerpo?: URLSearchParams) {
  let r: Response;
  try {
    r = await fetch(url, { ...(cuerpo ? { method: "POST", body: cuerpo } : {}), signal: AbortSignal.timeout(12000), headers: { ...(cuerpo ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 (ERP Campo Fertil)", Accept: tipo === "json" ? "application/json" : "text/html,application/xhtml+xml", "Accept-Language": "es-AR,es;q=0.9", ...extra }, cache: "no-store" });
  } catch (e) {
    // FB-195: el motivo real (sin respuesta, certificado, nombre del sitio…) para poder corregirlo
    const causa = (e as { cause?: { code?: string; message?: string } }).cause;
    const nombre = (e as Error).name === "TimeoutError" ? "no respondió a tiempo" : causa?.code ?? causa?.message ?? (e as Error).message;
    throw new Error(`no se pudo conectar con ${new URL(url).hostname} (${nombre})`);
  }
  if (!r.ok) throw new Error(`la página respondió ${r.status}`);
  return tipo === "json" ? r.json() : r.text();
}


/**
 * FB-224: el índice de cada día de la tabla del MAG (fecha, cabezas, importe, índice). Los días sin índice («- *»,
 * «Falta Cerrar») no se toman.
 */
export function interpretarNovilloDias(html: string): { fecha: Date; valor: Decimal }[] {
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const filas: { fecha: Date; valor: Decimal }[] = [];
  for (const m of texto.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4}) [\d.]+ [\d.]+,\d{2} (\d{1,3}(?:\.\d{3})*,\d{3})\b/g)) {
    const valor = new Decimal(m[4].replace(/\./g, "").replace(",", "."));
    if (valor.gt(0) && valor.lt(1e6)) filas.push({ fecha: new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])), valor });
  }
  return filas;
}

/**
 * FB-222: el MAG muestra de entrada solo el día de hoy; su formulario deja pedir un período (txtFechaIni / txtFechaFin,
 * dd/mm/aaaa, por POST). Se pide el mes entero (el actual, hasta hoy) y se toma el índice de «Totales», con fecha del
 * último día de ese mes.
 */
export async function traerNovilloMes(anio: number, mes: number, hoy = new Date()): Promise<{ fecha: Date; valor: Decimal; dias: { fecha: Date; valor: Decimal }[] }> {
  const p2 = (n: number) => String(n).padStart(2, "0");
  const fin = new Date(Date.UTC(anio, mes, 0));
  const hasta = fin.getTime() > dia(hoy).getTime() ? dia(hoy) : fin;
  const cuerpo = new URLSearchParams({ ID: "", CP: "", FLASH: "", USUARIO: "SIN IDENTIFICAR", OPCIONMENU: "", OPCIONSUBMENU: "",
    txtFechaIni: `01/${p2(mes)}/${anio}`, txtFechaFin: `${p2(hasta.getUTCDate())}/${p2(mes)}/${anio}` });
  const html = String(await bajar(FUENTE_NOVILLO, "texto", {}, cuerpo));
  const dias = interpretarNovilloDias(html); // FB-224: el día a día
  if (fin.getTime() > dia(hoy).getTime()) return { fecha: fin, valor: new Decimal(0), dias }; // FB-225: mes en curso: solo los días
  const k = interpretarIndiceNovillo(html); // el del mes: «Totales» (promedio ponderado por cabezas)
  return { fecha: fin, valor: k.valor, dias };
}

/** FB-222: índice novillo de cada mes del rango (también el actual, parcial). Devuelve lo nuevo y los meses sin dato. */
export async function traerNovilloRango(desde: Date, hasta: Date, hoy = new Date()): Promise<{ meses: number; nuevos: number; textos: string[]; errores: string[] }> {
  const meses: [number, number][] = [];
  for (let a = desde.getUTCFullYear(), m = desde.getUTCMonth() + 1; (a < hasta.getUTCFullYear() || (a === hasta.getUTCFullYear() && m <= hasta.getUTCMonth() + 1)) && meses.length < 24; m === 12 ? (a++, m = 1) : m++) meses.push([a, m]);
  let nuevos = 0; const textos: string[] = [], errores: string[] = [];
  const r = await Promise.allSettled(meses.map(([a, m]) => traerNovilloMes(a, m, hoy)));
  for (const [i, x] of r.entries()) {
    const nombre = `${String(meses[i][1]).padStart(2, "0")}/${meses[i][0]}`;
    if (x.status === "fulfilled") {
      if (x.value.dias.length) await guardar("CARNE_DIA", x.value.dias, "MAG");
      // FB-225: el del mes en curso no se guarda como índice del mes (los cálculos siguen con el del mes anterior)
      if (x.value.fecha.getTime() > dia(hoy).getTime()) { textos.push(`${nombre}: en curso, ${x.value.dias.length} día(s) (se toma el del mes anterior hasta que cierre)`); continue; }
      nuevos += await guardar("CARNE", [x.value], "MAG");
      textos.push(`${nombre}: ${x.value.valor.toString()} (promedio de ${x.value.dias.length} día(s))`);
    }
    else errores.push(`${nombre}: ${(x.reason as Error)?.message ?? x.reason}`);
  }
  return { meses: meses.length, nuevos, textos, errores };
}

/** FB-425: el histórico del Banco Nación trae compra y venta de la divisa: se guardan las dos. */
async function guardarDivisaHistorica(html: string, f: Date) {
  const n = await guardar("DOLAR_DIVISA", interpretarHistoricoBna(html, f), "BNA");
  await guardar("DOLAR_DIVISA_COMPRA", interpretarHistoricoBna(html, f, "compra"), "BNA").catch(() => 0);
  return n;
}
/** Días que ya tienen la divisa venta y compra (los demás se piden al histórico). */
async function diasConDivisa(desde: Date, hasta: Date) {
  const cs = await prisma.cotizacion.findMany({ where: { tipo: { in: ["DOLAR_DIVISA", "DOLAR_DIVISA_COMPRA"] }, fecha: { gte: desde, lte: hasta } }, select: { fecha: true, tipo: true } });
  const venta = new Set(cs.filter((c) => c.tipo === "DOLAR_DIVISA").map((c) => c.fecha.getTime()));
  return new Set(cs.filter((c) => c.tipo === "DOLAR_DIVISA_COMPRA" && venta.has(c.fecha.getTime())).map((c) => c.fecha.getTime()));
}

/**
 * FB-198: dólar divisa de un rango de fechas (días hábiles; los que ya están no se vuelven a pedir), de a 6 consultas
 * a la vez. Hasta 120 días.
 */
export async function traerDivisaRango(desde: Date, hasta: Date): Promise<{ dias: number; nuevos: number; errores: string[] }> {
  const tiene = await diasConDivisa(desde, hasta);
  const dias: Date[] = [];
  for (let t = desde.getTime(); t <= hasta.getTime() && dias.length < 120; t += 86400000) {
    const f = new Date(t);
    if (![0, 6].includes(f.getUTCDay()) && !tiene.has(t)) dias.push(f);
  }
  let nuevos = 0;
  const errores: string[] = [];
  for (let i = 0; i < dias.length; i += 6) {
    const r = await Promise.allSettled(dias.slice(i, i + 6).map(async (f) => guardarDivisaHistorica(String(await bajar(fuenteDivisaHistorica(f), "texto", AJAX)), f)));
    r.forEach((x, k) => { if (x.status === "fulfilled") nuevos += x.value; else errores.push(`${fmt(dias[i + k])}: ${(x.reason as Error)?.message ?? x.reason}`); });
  }
  return { dias: dias.length, nuevos, errores };
}

export interface ResultadoActualizacion { fecha: string; dolar: string; pizarra: string; divisa?: string; carne?: string }
const CLAVE_ULTIMA = "cotizaciones.ultima_actualizacion";

/** Trae dólar y pizarra. Sin «forzar», no vuelve a intentar si ya se intentó en las últimas 6 horas. */
export async function actualizarCotizaciones(forzar = false): Promise<ResultadoActualizacion | null> {
  const prev = await prisma.parametro.findUnique({ where: { clave: CLAVE_ULTIMA } });
  if (!forzar && prev) {
    const ant = leerResultado(prev.valor);
    if (ant && Date.now() - new Date(ant.fecha).getTime() < 6 * 3600000) return null;
  }
  const res: ResultadoActualizacion = { fecha: new Date().toISOString(), dolar: "", pizarra: "", divisa: "", carne: "" };
  const error = (e: unknown) => `No se pudo traer: ${(e as Error)?.message ?? String(e)}`;
  // FB-195: todas las fuentes a la vez (antes una detrás de otra: si alguna no respondía, tardaba más de un minuto y
  // la pantalla no mostraba nada). Cada una informa su resultado aunque las demás fallen.
  const novillo = async () => {
    // FB-222: el mes anterior (cerrado) y el actual (parcial), pidiendo cada mes al formulario del MAG
    try {
      const h = new Date();
      const r = await traerNovilloRango(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 1, 1)), h, h);
      res.carne = r.textos.length ? `OK ${r.textos.join(" · ")}${r.errores.length ? ` · ${r.errores.join(" · ")}` : ""}` : error(new Error(r.errores.join(" · ")));
    } catch (e) { res.carne = error(e); }
  };
  const dolar = async () => {
    try {
      const n = await guardar("DOLAR", interpretarDolar(await bajar(FUENTE_DOLAR, "json")), "BNA");
      res.dolar = `OK (${n} día(s) nuevos)`;
    } catch (e) { res.dolar = error(e); }
  };
  const divisa = async () => {
    try {
      const d = interpretarDivisaBna(String(await bajar(FUENTE_DIVISA, "texto")));
      const n = await guardar("DOLAR_DIVISA", [d], "BNA");
      res.divisa = `OK ${fmt(d.fecha)}: ${d.valor.toString()}${n ? "" : " (ya estaba)"}`;
    } catch (e) { res.divisa = error(e); }
    // FB-177: completar del histórico del Banco Nación los días hábiles de las últimas 2 semanas que falten (a la vez)
    try {
      const hoy = dia(new Date());
      // FB-197: los días hábiles de las últimas 6 semanas que falten, de a 6 consultas a la vez
      const tiene = await diasConDivisa(new Date(hoy.getTime() - 43 * 86400000), hoy);
      const dias = Array.from({ length: 42 }, (_, i) => new Date(hoy.getTime() - (i + 1) * 86400000)).filter((f) => ![0, 6].includes(f.getUTCDay()) && !tiene.has(f.getTime()));
      const r: PromiseSettledResult<number>[] = [];
      for (let i = 0; i < dias.length; i += 6) r.push(...(await Promise.allSettled(dias.slice(i, i + 6).map(async (f) => guardarDivisaHistorica(String(await bajar(fuenteDivisaHistorica(f), "texto", AJAX)), f)))));
      const completados = r.reduce((a, x) => a + (x.status === "fulfilled" ? x.value : 0), 0);
      const fallas = r.filter((x): x is PromiseRejectedResult => x.status === "rejected");
      if (completados) res.divisa = `${res.divisa} · ${completados} día(s) anteriores completados`;
      if (fallas.length) res.divisa = `${res.divisa} · el histórico no respondió (${fallas.length}: ${(fallas[0].reason as Error)?.message ?? fallas[0].reason})`;
    } catch { /* sin base o sin red: queda para el próximo intento */ }
  };
  const pizarra = async () => {
    try {
      const p = interpretarPizarra(String(await bajar(FUENTE_PIZARRA, "texto")));
      const granos = Object.keys(p.precios) as Grano[];
      if (!granos.length) throw new Error("no se encontraron precios en la página");
      const f = p.fecha ?? dia(new Date());
      let n = 0;
      for (const g of granos) n += await guardar(g, [{ fecha: f, valor: p.precios[g]! }], "BCR");
      res.pizarra = `OK ${fmt(f)}: ${granos.map((g) => NOMBRE_GRANO[g]).join(", ")}${n ? "" : " (ya estaban)"}`;
    } catch (e) { res.pizarra = error(e); }
  };
  await Promise.all([novillo(), dolar(), divisa(), pizarra()]);
  await prisma.parametro.upsert({
    where: { clave: CLAVE_ULTIMA },
    create: { clave: CLAVE_ULTIMA, nombre: "Última actualización de cotizaciones", valor: escribirResultado(res), descripcion: "Se completa sola al traer el dólar y la pizarra (FB-080)" },
    update: { valor: escribirResultado(res) },
  });
  // FB-232: con las cotizaciones nuevas, la cosecha sin contrato (o a fijar) se vuelve a valorizar
  await import("./planta/contratos").then((m) => m.revalorizarCosechas());
  // FB-437: los gastos en dólares con fecha de pago toman el dólar nuevo
  await import("./agro/gastos").then((m) => m.actualizarCotizacionGastos()).catch(() => 0);
  return res;
}

export async function ultimaActualizacion(): Promise<ResultadoActualizacion | null> {
  const p = await prisma.parametro.findUnique({ where: { clave: CLAVE_ULTIMA } });
  return p ? leerResultado(p.valor) : null;
}

// Texto legible en Configuración → Parámetros: "aaaa-mm-ddThh:mm:ssZ | Dólar: … | Pizarra: …"
const escribirResultado = (r: ResultadoActualizacion) => `${r.fecha} | Dólar: ${r.dolar} | Pizarra: ${r.pizarra} | Divisa: ${r.divisa ?? ""} | Novillo: ${r.carne ?? ""}`;
function leerResultado(v: string): ResultadoActualizacion | null {
  // (los registros viejos pueden traer un campo «BCRA:» de antes: se ignora)
  const partes = v.split(" | ").filter((x) => !x.startsWith("BCRA: "));
  const [fecha, dolar, pizarra, divisa, carne] = partes;
  return fecha && !Number.isNaN(new Date(fecha).getTime()) ? { fecha, dolar: (dolar ?? "").replace(/^Dólar: /, ""), pizarra: (pizarra ?? "").replace(/^Pizarra: /, ""), divisa: (divisa ?? "").replace(/^Divisa: /, ""), carne: (carne ?? "").replace(/^Novillo: /, "") } : null;
}
