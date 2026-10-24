// Importación de viajes ya hechos desde la planilla de la empresa (FB-061):
//   Fecha | Cereal | Origen | Destino | Cliente | Kilómetros | Carta de porte | Kilos | Tarifa | Chofer
// Origen, destino y kilómetros son opcionales (sin origen/destino el viaje queda con «Origen/Destino sin especificar»).
// La unidad (tractor + acoplado) sale del chofer: la que tiene asignada. Con unidad, el viaje entra Finalizado (listo para
// liquidar); sin unidad queda Pendiente hasta asignarla en el viaje. Clientes, cereales y lugares que no existan se crean
// marcados «para revisar». La confirmación vuelve a analizar todo contra la base (no confía en la vista previa) y guarda
// en una sola transacción: o entran todos los viajes o ninguno.
// Volver a importar (FB-097): una fila de un viaje ya cargado no lo duplica, pero completa los datos que le faltan
// (km, tarifa, carta de porte, cereal, origen/destino, campo/lote, neto, observaciones) sin pisar nunca lo cargado.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { calcularImporte, netoViaje, numeroViaje } from "./calculos";
import { PORCENTAJE_TARIFA, comisionSobreTarifa } from "./servicio";
import { aprenderDistancia } from "./distancias";

export const MAX_FILAS_VIAJES = 2000;
// Dos lugares distintos (un viaje no puede tener el mismo origen y destino): así se puede editar el viaje después.
export const ORIGEN_SIN_ESPECIFICAR = "Origen sin especificar";
export const DESTINO_SIN_ESPECIFICAR = "Destino sin especificar";

type Columna = "fecha" | "producto" | "origen" | "destino" | "cliente" | "km" | "cartaPorte" | "kilos" | "toneladas" | "tarifa" | "chofer" | "observaciones" | "campo" | "lote" | "merma" | "kilosNetos";
// El orden importa: «Kilómetros» se reconoce antes que «Kilos».
const SINONIMOS: [Columna, RegExp][] = [
  ["fecha", /^(fecha|dia)/],
  ["km", /^(km|kms|kilometr|distancia)/],
  ["cartaPorte", /(carta|ctg|cpe|remito|c p$|^cp$)/],
  // Mercadería propia (FB-085): campo/lote de donde sale y neto después de secado y limpieza
  ["kilosNetos", /^(kilos|kg|kgs|peso|toneladas|tn) netos?$/],
  ["merma", /^(merma|% ?merma|humedad y basura)/],
  ["campo", /^(campo|establecimiento)( de origen)?$/],
  ["lote", /^lote/],
  ["kilos", /^(kilos|kg|kgs|peso|neto|kilogramos)/],
  ["toneladas", /^(toneladas|tn|tns|ton)$/],
  ["producto", /^(cereal|grano|producto|mercaderia|carga|cultivo)/],
  ["origen", /^(origen|procedencia|carga en|lugar de carga)/],
  ["destino", /^(destino|descarga|lugar de descarga|entrega)/],
  ["cliente", /^(cliente|dador|razon social|empresa)/],
  ["tarifa", /^(tarifa|precio|valor|\$)/],
  ["chofer", /^(chofer|conductor|camionero)/],
  ["observaciones", /^(observ|nota|coment)/],
];
const NOMBRE_USO: Record<Columna, string> = { fecha: "Fecha", producto: "Cereal", origen: "Origen", destino: "Destino", cliente: "Cliente", km: "Kilómetros", cartaPorte: "Carta de porte", kilos: "Kilos", toneladas: "Toneladas", tarifa: "Tarifa ($ por tonelada)", chofer: "Chofer", observaciones: "Observaciones", campo: "Campo (mercadería propia)", lote: "Lote", merma: "Merma %", kilosNetos: "Kilos netos" };

export interface FilaViaje {
  n: number;
  fecha: string | null; // aaaa-mm-dd
  fechaTexto: string;
  cliente: string;
  producto: string | null;
  origen: string | null;
  destino: string | null;
  km: string | null;
  cartaPorte: string | null;
  kilos: string | null; // como vino en la planilla
  toneladas: string | null; // calculadas (kilos / 1000)
  tarifa: string | null;
  chofer: string;
  observaciones: string | null;
  campo?: string | null; // FB-085: si viene, es mercadería propia
  lote?: string | null;
  merma?: string | null;
  kilosNetos?: string | null;
  // Resultado del análisis
  campoId?: number | null;
  loteId?: number | null;
  mermaPorcentaje?: string | null;
  toneladasNetas?: string | null;
  choferNombre?: string;
  unidad?: string | null;
  importe?: string;
  /** Viaje ya cargado que esta fila completa (FB-097) y qué datos le agrega. */
  existente?: { id: number; numero: string } | null;
  completar?: { clave: ClaveCompletar; texto: string }[];
  errores: string[];
  avisos: string[];
}
export type ClaveCompletar = "km" | "tarifa" | "cartaPorte" | "producto" | "origen" | "destino" | "campo" | "neto" | "observaciones";
export interface PreviaViajes { columnas: { titulo: string; uso: string }[]; filas: FilaViaje[]; resumen: string[] }
export interface ResultadoViajes { completados: number; viajes: number; finalizados: number; pendientes: number; clientes: number; lugares: number; productos: number; desde: string | null; hasta: string | null }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const titulo = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(.-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s).trim().replace(/\s+/g, " ");

/** dd/mm/aaaa, aaaa-mm-dd o número de serie de Excel → aaaa-mm-dd. */
export function fechaIsoImport(t: string): string | null {
  const s = t.trim();
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  let d: Date | null = null;
  if (m) d = new Date(Date.UTC(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[2]) - 1, Number(m[1])));
  else if (/^\d{4}-\d{2}-\d{2}/.test(s)) d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  else if (/^\d{5}$/.test(s)) d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
  if (!d || Number.isNaN(d.getTime())) return null;
  if (m && (d.getUTCDate() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1)) return null; // 31/02, 13/13…
  return d.toISOString().slice(0, 10);
}

/** Número de la planilla ("30.000", "1.234,50", "$ 25.000") → texto decimal, null si vacío, "NaN" si inválido. */
export function numeroPlanilla(t: string | null): string | null {
  if (!t) return null;
  return parsearNumero(t.replace(/\$/g, "").replace(/^ARS/i, ""));
}

/** Kilos → toneladas. Un número chico (≤ 80) ya viene en toneladas. */
export function toneladasDeKilos(texto: string | null): { tn: string | null; error?: string; aviso?: string } {
  const p = numeroPlanilla(texto);
  if (p === null) return { tn: null, error: "faltan los kilos" };
  if (p === "NaN" || Number(p) <= 0) return { tn: null, error: `kilos inválidos “${texto}”` };
  const v = new Decimal(p);
  if (v.lte(80)) return { tn: v.toDecimalPlaces(4).toString(), aviso: `“${texto}” se tomó como toneladas` };
  if (v.lt(1000)) return { tn: null, error: `revisá los kilos “${texto}” (¿son toneladas o kilos?)` };
  const tn = v.div(1000).toDecimalPlaces(4);
  if (tn.gt(80)) return { tn: null, error: `revisá los kilos “${texto}” (más de 80 t)` };
  return { tn: tn.toString() };
}

function detectarColumnas(encabezado: string[]): (Columna | null)[] {
  const usados = new Set<Columna>();
  return encabezado.map((h) => {
    const n = norm(h.replace(/\*/g, ""));
    if (!n) return null;
    const c = SINONIMOS.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null;
    if (c) usados.add(c);
    return c;
  });
}

/** Vista previa: lee la planilla, reconoce las columnas por su título y analiza cada fila contra la base. */
export async function prepararImportacionViajes(matriz: string[][]): Promise<PreviaViajes> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => c.trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  // El encabezado es la primera fila que tenga una columna de fecha y una de chofer o cliente (puede haber títulos arriba)
  const iEnc = utiles.findIndex(({ f }) => { const c = detectarColumnas(f); return c.includes("fecha") && (c.includes("chofer") || c.includes("cliente")); });
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos (Fecha, Cereal, Origen, Destino, Cliente, Kilómetros, Carta de porte, Kilos, Tarifa, Chofer)");
  const enc = utiles[iEnc];
  const resto = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => c.includes("borrar esta fila")));
  if (resto.length > MAX_FILAS_VIAJES) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_VIAJES}`);
  const cols = detectarColumnas(enc.f);
  const faltan = (["fecha", "cliente", "chofer", "kilos", "tarifa"] as Columna[]).filter((c) => !cols.includes(c) && !(c === "kilos" && cols.includes("toneladas")));
  if (faltan.length) throw new Error(`Faltan columnas: ${faltan.map((c) => NOMBRE_USO[c]).join(", ")}`);
  const val = (f: string[], c: Columna) => { const j = cols.indexOf(c); return j < 0 ? null : (f[j] ?? "").trim() || null; };
  const filas: FilaViaje[] = resto
    // Filas de totales o subtítulos (sin fecha ni chofer) no son viajes
    .filter(({ f }) => val(f, "fecha") || val(f, "chofer"))
    .map(({ f, n }) => ({
      n, fecha: null, fechaTexto: val(f, "fecha") ?? "", cliente: val(f, "cliente") ?? "", producto: val(f, "producto"), origen: val(f, "origen"), destino: val(f, "destino"),
      km: val(f, "km"), cartaPorte: val(f, "cartaPorte"), kilos: val(f, "kilos") ?? (val(f, "toneladas") ? `${val(f, "toneladas")}` : null), toneladas: null,
      tarifa: val(f, "tarifa"), chofer: val(f, "chofer") ?? "", observaciones: val(f, "observaciones"),
      campo: val(f, "campo"), lote: val(f, "lote"), merma: val(f, "merma"), kilosNetos: val(f, "kilosNetos"), errores: [], avisos: [],
    }));
  await analizar(filas, prisma);
  const usos = enc.f.map((t, j) => ({ titulo: t.trim() || "(sin título)", uso: cols[j] ? NOMBRE_USO[cols[j]!] : "no se usa" }));
  return { columnas: usos, filas, resumen: resumen(filas) };
}

type Db = Tx | typeof prisma;
type ChoferBase = { id: number; nombre: string; apellido: string; dni: string; activo: boolean; modalidadLiquidacion: string | null };

/** Busca el chofer por «Apellido, Nombre», «Nombre Apellido», solo el apellido (si es único) o el DNI. */
export function buscarChofer(texto: string, choferes: ChoferBase[]): { chofer?: ChoferBase; error?: string } {
  const n = norm(texto);
  if (!n) return { error: "falta el chofer" };
  const palabras = n.split(" ").sort().join(" ");
  const exactos = choferes.filter((c) => {
    const nom = norm(c.nombre), ape = norm(c.apellido);
    return [`${ape} ${nom}`, `${nom} ${ape}`].includes(n) || `${ape} ${nom}`.split(" ").sort().join(" ") === palabras || c.dni.replace(/\D/g, "") === texto.replace(/\D/g, "");
  });
  if (exactos.length === 1) return { chofer: exactos[0] };
  if (exactos.length > 1) return { error: `“${texto}” coincide con varios choferes: escribí apellido y nombre completos` };
  // Parcial: todas las palabras escritas están en el nombre del chofer (ej. solo el apellido, o «Perez J.»)
  const partes = n.split(" ").filter((p) => p.length > 1);
  const parciales = choferes.filter((c) => { const ws = norm(`${c.apellido} ${c.nombre}`).split(" "); return partes.length > 0 && partes.every((p) => ws.some((w) => w === p || (p.length >= 3 && w.startsWith(p)))); });
  if (parciales.length === 1) return { chofer: parciales[0] };
  if (parciales.length > 1) return { error: `“${texto}” coincide con varios choferes (${parciales.map((c) => `${c.apellido}, ${c.nombre}`).join(" / ")}): escribilo completo` };
  return { error: `no se encontró el chofer “${texto}” (revisá cómo está cargado en Choferes)` };
}

/** Analiza cada fila contra la base: chofer y su unidad, clientes/lugares/cereales nuevos, duplicados. */
async function analizar(filas: FilaViaje[], db: Db) {
  const [choferes, unidades, clientes, lugares, productos] = [
    await db.chofer.findMany({ select: { id: true, nombre: true, apellido: true, dni: true, activo: true, modalidadLiquidacion: true } }),
    await db.unidad.findMany({ where: { activo: true, choferId: { not: null } }, include: { camion: true, acoplado: true } }),
    await db.cliente.findMany({ select: { razonSocial: true } }),
    await db.lugar.findMany({ select: { nombre: true } }),
    await db.productoCarga.findMany({ select: { nombre: true } }),
  ];
  const campos = filas.some((f) => f.campo || f.lote) ? await db.campo.findMany({ select: { id: true, nombre: true, lotes: { select: { id: true, nombre: true } } } }) : [];
  const cartas = filas.map((f) => f.cartaPorte).filter((c): c is string => !!c);
  const yaCargados = cartas.length ? await db.viaje.findMany({ where: { cartaPorte: { in: cartas }, estado: { not: "CANCELADO" } }, select: SELECT_EXISTENTE }) : [];
  // Viajes ya cargados del mismo chofer en esas fechas: una fila sin carta de porte con igual fecha, chofer y toneladas se toma como repetida
  const fechasArchivo = filas.map((f) => (f.fechaTexto ? fechaIsoImport(f.fechaTexto) : null)).filter((x): x is string => !!x);
  const mismosDias = fechasArchivo.length ? await db.viaje.findMany({ where: { fecha: { in: [...new Set(fechasArchivo)].map((x) => new Date(`${x}T00:00:00.000Z`)) }, estado: { not: "CANCELADO" } }, select: SELECT_EXISTENTE }) : [];
  const existe = (lista: { nombre?: string; razonSocial?: string }[], t: string) => lista.some((x) => norm(x.nombre ?? x.razonSocial ?? "") === norm(t));
  const hoy = new Date().toISOString().slice(0, 10);
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = []; f.existente = null; f.completar = []; f.unidad = null; f.importe = undefined; f.choferNombre = undefined; f.campoId = null; f.loteId = null; f.mermaPorcentaje = null; f.toneladasNetas = null;
    f.fecha = f.fechaTexto ? fechaIsoImport(f.fechaTexto) : null;
    if (!f.fechaTexto) f.errores.push("falta la fecha");
    else if (!f.fecha) f.errores.push(`fecha inválida “${f.fechaTexto}” (usá dd/mm/aaaa)`);
    else if (f.fecha > hoy) f.errores.push("la fecha es posterior a hoy");
    if (!f.cliente) f.errores.push("falta el cliente");
    else if (!existe(clientes, f.cliente)) f.avisos.push(`cliente nuevo: se crea “${f.cliente.trim().replace(/\s+/g, " ")}” (completá su ficha después)`);
    if (f.producto && !existe(productos, f.producto)) f.avisos.push(`cereal nuevo: se agrega “${titulo(f.producto)}”`);
    for (const [lugar, que] of [[f.origen, "origen"], [f.destino, "destino"]] as const) if (lugar && !existe(lugares, lugar)) f.avisos.push(`${que} nuevo: se agrega “${titulo(lugar)}”`);
    if (!f.origen || !f.destino) f.avisos.push(`sin ${!f.origen && !f.destino ? "origen ni destino" : !f.origen ? "origen" : "destino"}: queda «sin especificar»`);
    if (f.km) { const k = numeroPlanilla(f.km); if (k === "NaN" || (k !== null && !/^\d+(\.0+)?$/.test(k))) f.errores.push(`kilómetros inválidos “${f.km}”`); }
    const tn = toneladasDeKilos(f.kilos);
    f.toneladas = tn.tn;
    if (tn.error) f.errores.push(tn.error);
    if (tn.aviso) f.avisos.push(tn.aviso);
    // Mercadería propia (FB-085): campo (y lote) de donde sale, y neto después de secado y limpieza
    if (f.campo) {
      const c = campos.find((x) => norm(x.nombre) === norm(f.campo!));
      if (!c) f.errores.push(`no existe el campo “${f.campo}” (importalo primero en Campos)`);
      else {
        f.campoId = c.id;
        if (f.lote) { const l = c.lotes.find((x) => norm(x.nombre) === norm(f.lote!)); if (l) f.loteId = l.id; else f.errores.push(`el campo ${c.nombre} no tiene el lote “${f.lote}”`); }
        else f.avisos.push("mercadería propia sin lote: se asigna al campo");
      }
    } else if (f.lote) f.errores.push("indicá el campo del lote");
    if (f.merma || f.kilosNetos) {
      if (!f.campo) f.errores.push("la merma y los kilos netos son de la mercadería propia: indicá el campo");
      const merma = f.merma ? numeroPlanilla(f.merma.replace(/%/g, "")) : null;
      const netos = f.kilosNetos ? toneladasDeKilos(f.kilosNetos) : null;
      if (merma === "NaN") f.errores.push(`merma inválida “${f.merma}”`);
      if (netos?.error) f.errores.push(netos.error.replace("kilos", "kilos netos"));
      if (merma !== "NaN" && !netos?.error && f.toneladas) {
        const n = netoViaje({ toneladas: f.toneladas, toneladasDestino: f.toneladas, mermaPorcentaje: merma, toneladasNetas: netos?.tn ?? null });
        if (n.error) f.errores.push(n.error.campo === "toneladasNetas" ? "los kilos netos no pueden superar los kilos descargados" : "la merma tiene que estar entre 0 y 100 %");
        else { f.toneladasNetas = n.netas?.toString() ?? null; f.mermaPorcentaje = n.merma?.toString() ?? null; }
      }
    }
    const tarifa = numeroPlanilla(f.tarifa);
    if (tarifa === "NaN" || (tarifa !== null && Number(tarifa) < 0)) f.errores.push(`tarifa inválida “${f.tarifa}”`);
    else if (tarifa === null) f.avisos.push("sin tarifa: el viaje queda con importe $ 0 (se puede cargar después)");
    else if (f.toneladas) f.importe = calcularImporte("POR_TONELADA", tarifa, { toneladas: f.toneladas }).toString();
    const ch = buscarChofer(f.chofer, choferes);
    if (ch.error) f.errores.push(ch.error);
    if (ch.chofer) {
      f.choferNombre = `${ch.chofer.apellido}, ${ch.chofer.nombre}`;
      if (!ch.chofer.activo) f.avisos.push("el chofer está dado de baja");
      const u = unidades.find((x) => x.choferId === ch.chofer!.id);
      if (u) f.unidad = u.nombre;
      else f.avisos.push("el chofer no tiene unidad asignada: el viaje queda Pendiente hasta asignarla");
    }
    if (f.cartaPorte) {
      // FB-062: el N° de carta de porte / remito se repite entre clientes distintos; solo es duplicado con el MISMO cliente
      const k = `cp|${norm(f.cliente)}|${norm(f.cartaPorte)}`;
      const ya = yaCargados.find((v) => norm(v.cartaPorte ?? "") === norm(f.cartaPorte!) && norm(v.cliente.razonSocial) === norm(f.cliente));
      if (vistos.has(k)) f.errores.push(`N° ${f.cartaPorte} repetido para el mismo cliente en la fila ${vistos.get(k)}`);
      else { vistos.set(k, f.n); if (ya) compararConExistente(f, ya, `el N° ${f.cartaPorte} ya está cargado para ${ya.cliente.razonSocial}`); }
    } else {
      f.avisos.push("sin carta de porte");
      const ch2 = ch.chofer;
      const igual = ch2 && f.fecha && f.toneladas ? mismosDias.find((v) => v.choferId === ch2.id && v.fecha.toISOString().slice(0, 10) === f.fecha && new Decimal((v.toneladasDestino ?? v.toneladas ?? 0).toString()).eq(f.toneladas!)) : null;
      const k = `${f.fecha}|${ch2?.id}|${f.toneladas}`;
      if (ch2 && f.fecha && f.toneladas) { if (vistos.has(k)) f.avisos.push(`misma fecha, chofer y toneladas que la fila ${vistos.get(k)}: revisá que no esté repetido`); else vistos.set(k, f.n); }
      if (igual) compararConExistente(f, igual, "ya cargado (misma fecha, chofer y toneladas)");
    }
  }
}

const SELECT_EXISTENTE = {
  id: true, numero: true, fecha: true, choferId: true, toneladas: true, toneladasDestino: true, kmReales: true, tarifaValor: true, cartaPorte: true,
  producto: { select: { nombre: true } }, origen: { select: { nombre: true } }, destino: { select: { nombre: true } }, campoId: true, toneladasNetas: true,
  observaciones: true, facturaId: true, cliente: { select: { razonSocial: true } },
} as const;
type Existente = { id: number; numero: number; kmReales: number | null; tarifaValor: { toString(): string } | null; cartaPorte: string | null; producto: { nombre: string } | null; origen: { nombre: string }; destino: { nombre: string }; campoId: number | null; toneladasNetas: { toString(): string } | null; observaciones: string | null; facturaId: number | null };

const miles = (n: number) => n.toLocaleString("es-AR");
/**
 * Fila de un viaje ya cargado (FB-097): no se duplica; si la planilla trae datos que al viaje le faltan, se completan
 * (nunca se pisa lo cargado). Si no hay nada para completar, la fila queda como ya cargada (no se importa).
 */
function compararConExistente(f: FilaViaje, v: Existente, motivo: string) {
  const comp: { clave: ClaveCompletar; texto: string }[] = [], dif: string[] = [];
  const km = f.km ? numeroPlanilla(f.km) : null;
  if (km && km !== "NaN") { if (v.kmReales === null) comp.push({ clave: "km", texto: `km ${miles(Number(km))}` }); else if (v.kmReales !== Number(km)) dif.push(`km: ${miles(v.kmReales)} en el ERP, ${miles(Number(km))} en la planilla`); }
  const tarifa = numeroPlanilla(f.tarifa);
  if (tarifa && tarifa !== "NaN" && Number(tarifa) > 0) {
    const actual = v.tarifaValor ? Number(v.tarifaValor.toString()) : 0;
    if (!actual) { if (v.facturaId) dif.push("tarifa: el viaje ya está facturado, no se completa"); else comp.push({ clave: "tarifa", texto: `tarifa $ ${miles(Number(tarifa))}` }); }
    else if (actual !== Number(tarifa)) dif.push(`tarifa: $ ${miles(actual)} en el ERP, $ ${miles(Number(tarifa))} en la planilla`);
  }
  if (f.cartaPorte && !v.cartaPorte) comp.push({ clave: "cartaPorte", texto: `carta de porte ${f.cartaPorte}` });
  if (f.producto) { if (!v.producto) comp.push({ clave: "producto", texto: `cereal ${f.producto}` }); else if (norm(v.producto.nombre) !== norm(f.producto)) dif.push(`cereal: ${v.producto.nombre} en el ERP, ${f.producto} en la planilla`); }
  for (const [lugar, actual, generico, clave] of [[f.origen, v.origen.nombre, ORIGEN_SIN_ESPECIFICAR, "origen"], [f.destino, v.destino.nombre, DESTINO_SIN_ESPECIFICAR, "destino"]] as const) {
    if (!lugar) continue;
    if (actual === generico) comp.push({ clave, texto: `${clave} ${lugar}` });
    else if (norm(actual) !== norm(lugar)) dif.push(`${clave}: ${actual} en el ERP, ${lugar} en la planilla`);
  }
  if (f.campoId && !v.campoId) comp.push({ clave: "campo", texto: `campo ${f.campo}${f.lote ? ` · lote ${f.lote}` : ""}` });
  if (f.toneladasNetas && v.toneladasNetas === null) comp.push({ clave: "neto", texto: `neto ${Number(f.toneladasNetas).toLocaleString("es-AR", { maximumFractionDigits: 2 })} t` });
  if (f.observaciones && !v.observaciones) comp.push({ clave: "observaciones", texto: "observaciones" });
  const viaje = `viaje ${numeroViaje(v.numero)}`;
  // Del viaje ya cargado no importan los avisos de alta (cliente nuevo, sin unidad, sin tarifa…)
  f.avisos = dif.map((x) => `${x} (queda el del ERP)`);
  if (!comp.length) { f.errores.push(`${motivo} (${viaje}) y no tiene datos nuevos para completar`); return; }
  f.existente = { id: v.id, numero: numeroViaje(v.numero) };
  f.completar = comp;
  f.importe = undefined;
}

function resumen(filas: FilaViaje[]): string[] {
  const completan = filas.filter((f) => !f.errores.length && f.existente).length;
  const ok = filas.filter((f) => !f.errores.length && !f.existente);
  const r: string[] = [];
  if (completan) r.push(`${completan} completan viajes ya cargados`);
  const fechas = ok.map((f) => f.fecha!).sort();
  if (fechas.length) r.push(`del ${fechas[0].split("-").reverse().join("/")} al ${fechas.at(-1)!.split("-").reverse().join("/")}`);
  const sinUnidad = ok.filter((f) => !f.unidad).length;
  if (sinUnidad) r.push(`${sinUnidad} sin unidad (quedan Pendientes)`);
  const nuevos = (pref: string) => new Set(ok.flatMap((f) => f.avisos.filter((a) => a.startsWith(pref)).map((a) => norm(a)))).size;
  const c = nuevos("cliente nuevo"), l = nuevos("origen nuevo") + nuevos("destino nuevo"), p = nuevos("cereal nuevo");
  if (c) r.push(`${c} cliente(s) nuevo(s)`);
  if (l) r.push(`${l} lugar(es) nuevo(s)`);
  if (p) r.push(`${p} cereal(es) nuevo(s)`);
  return r;
}

/** Confirma: vuelve a analizar todo y crea los viajes en una sola transacción (o ninguno si algo falla). */
export async function confirmarImportacionViajes(entrada: FilaViaje[], usuarioId: number): Promise<{ ok: true; r: ResultadoViajes } | { ok: false; errores: string[] }> {
  if (entrada.length > MAX_FILAS_VIAJES) return { ok: false, errores: [`Máximo ${MAX_FILAS_VIAJES} filas por importación`] };
  // Solo se toman los datos de la planilla; todo lo calculado se recalcula acá
  const filas: FilaViaje[] = entrada.map((f) => ({
    n: Number(f.n), fecha: null, fechaTexto: String(f.fechaTexto ?? ""), cliente: String(f.cliente ?? ""), producto: f.producto ? String(f.producto) : null,
    origen: f.origen ? String(f.origen) : null, destino: f.destino ? String(f.destino) : null, km: f.km ? String(f.km) : null, cartaPorte: f.cartaPorte ? String(f.cartaPorte).slice(0, 40) : null,
    kilos: f.kilos ? String(f.kilos) : null, toneladas: null, tarifa: f.tarifa ? String(f.tarifa) : null, chofer: String(f.chofer ?? ""), observaciones: f.observaciones ? String(f.observaciones).slice(0, 2000) : null,
    campo: f.campo ? String(f.campo) : null, lote: f.lote ? String(f.lote) : null, merma: f.merma ? String(f.merma) : null, kilosNetos: f.kilosNetos ? String(f.kilosNetos) : null,
    errores: [], avisos: [],
  }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const mal = filas.filter((f) => f.errores.length);
    if (mal.length) return { ok: false as const, errores: mal.map((f) => `Fila ${f.n}: ${f.errores.join(" · ")}`) };

    const r: ResultadoViajes = { completados: 0, viajes: 0, finalizados: 0, pendientes: 0, clientes: 0, lugares: 0, productos: 0, desde: null, hasta: null };
    const cache = new Map<string, number>();
    const buscarOCrear = async (tipo: "cliente" | "lugar" | "producto", texto: string): Promise<number> => {
      const k = `${tipo}|${norm(texto)}`;
      if (cache.has(k)) return cache.get(k)!;
      let id: number;
      if (tipo === "cliente") {
        const todos = await tx.cliente.findMany({ select: { id: true, razonSocial: true } });
        const x = todos.find((c) => norm(c.razonSocial) === norm(texto));
        id = x?.id ?? (r.clientes++, (await tx.cliente.create({ data: { razonSocial: texto.trim().replace(/\s+/g, " "), revisar: true } })).id);
      } else if (tipo === "lugar") {
        const todos = await tx.lugar.findMany({ select: { id: true, nombre: true } });
        const x = todos.find((c) => norm(c.nombre) === norm(texto));
        const generico = texto === ORIGEN_SIN_ESPECIFICAR || texto === DESTINO_SIN_ESPECIFICAR;
        id = x?.id ?? (!generico && r.lugares++, (await tx.lugar.create({ data: { nombre: generico ? texto : titulo(texto), revisar: !generico } })).id);
      } else {
        const todos = await tx.productoCarga.findMany({ select: { id: true, nombre: true } });
        const x = todos.find((c) => norm(c.nombre) === norm(texto));
        id = x?.id ?? (r.productos++, (await tx.productoCarga.create({ data: { nombre: titulo(texto), revisar: true } })).id);
      }
      cache.set(k, id);
      return id;
    };

    const choferes = await tx.chofer.findMany({ select: { id: true, nombre: true, apellido: true, dni: true, activo: true, modalidadLiquidacion: true, porcentajeComision: true } });
    const unidades = await tx.unidad.findMany({ where: { activo: true, choferId: { not: null } } });
    // Viajes ya cargados: solo se completan los datos que les faltan (FB-097)
    for (const f of filas.filter((x) => x.existente)) {
      const v = await tx.viaje.findUniqueOrThrow({ where: { id: f.existente!.id }, include: { chofer: true } });
      const claves = new Set(f.completar!.map((c) => c.clave));
      const data: Record<string, unknown> = {};
      const km = f.km ? Number(numeroPlanilla(f.km)) : null;
      if (claves.has("km") && v.kmReales === null && km !== null) Object.assign(data, { kmReales: km, ...(v.kmCargados === null ? { kmCargados: km } : {}) });
      const tarifa = numeroPlanilla(f.tarifa);
      if (claves.has("tarifa") && tarifa && !v.facturaId && !(v.tarifaValor && Number(v.tarifaValor) > 0)) {
        const tn = (v.toneladasDestino ?? v.toneladas ?? 0).toString();
        const importe = calcularImporte("POR_TONELADA", tarifa, { toneladas: tn });
        Object.assign(data, { tarifaModalidad: "POR_TONELADA", tarifaValor: tarifa, importe: importe.toString() });
        // El chofer cobra la misma tarifa si todavía no tiene una y no está liquidado (con sueldo fijo no lleva tarifa)
        if (v.chofer && !v.liquidacionId && !Number(v.importeChofer) && v.chofer.modalidadLiquidacion !== "SUELDO_FIJO") {
          const pct = v.chofer.porcentajeComision && Number(v.chofer.porcentajeComision) > 0 ? new Decimal(v.chofer.porcentajeComision.toString()) : null;
          Object.assign(data, { tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: tarifa, importeChofer: importe.toString(), comisionBase: PORCENTAJE_TARIFA, comisionValor: pct?.toString() ?? null, comisionImporte: comisionSobreTarifa(importe, pct).toString() });
        }
      }
      if (claves.has("cartaPorte") && !v.cartaPorte && f.cartaPorte) data.cartaPorte = f.cartaPorte;
      if (claves.has("producto") && !v.productoId && f.producto) data.productoId = await buscarOCrear("producto", f.producto);
      if (claves.has("origen") && f.origen) data.origenId = await buscarOCrear("lugar", f.origen);
      if (claves.has("destino") && f.destino) data.destinoId = await buscarOCrear("lugar", f.destino);
      if (claves.has("campo") && !v.campoId && f.campoId) Object.assign(data, { mercaderiaPropia: true, campoId: f.campoId, loteId: f.loteId ?? null });
      if (claves.has("neto") && v.toneladasNetas === null && (f.mermaPorcentaje || f.toneladasNetas)) {
        const n = netoViaje({ toneladas: v.toneladas?.toString() ?? null, toneladasDestino: v.toneladasDestino?.toString() ?? null, mermaPorcentaje: f.mermaPorcentaje ?? null, toneladasNetas: f.toneladasNetas ?? null });
        if (!n.error && n.netas) Object.assign(data, { toneladasNetas: n.netas.toString(), mermaPorcentaje: n.merma?.toString() ?? null });
      }
      if (claves.has("observaciones") && !v.observaciones && f.observaciones) data.observaciones = f.observaciones;
      if (!Object.keys(data).length) continue;
      const antes = Object.fromEntries(Object.keys(data).map((k) => [k, (v as Record<string, unknown>)[k] ?? null]));
      await tx.viaje.update({ where: { id: v.id }, data });
      if (data.kmReales) await aprenderDistancia(tx, (data.origenId as number) ?? v.origenId, (data.destinoId as number) ?? v.destinoId, data.kmReales as number, usuarioId);
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: v.id, antes, despues: { ...data, origen: "importación: datos que faltaban" } }, tx);
      r.completados++;
    }
    // Los números de viaje se asignan en orden de fecha
    const orden = [...filas].filter((x) => !x.existente).sort((a, b) => a.fecha!.localeCompare(b.fecha!) || a.n - b.n);
    for (const f of orden) {
      const chofer = choferes.find((c) => c.id === buscarChofer(f.chofer, choferes).chofer!.id)!;
      const unidad = unidades.find((u) => u.choferId === chofer.id) ?? null;
      const tarifa = numeroPlanilla(f.tarifa);
      const tn = f.toneladas!;
      const importe = tarifa ? calcularImporte("POR_TONELADA", tarifa, { toneladas: tn }) : new Decimal(0);
      // El monto del chofer es la misma tarifa (su comisión = % de su ficha); con sueldo fijo no lleva tarifa
      const conTarifaChofer = !!tarifa && chofer.modalidadLiquidacion !== "SUELDO_FIJO";
      const importeChofer = conTarifaChofer ? importe : new Decimal(0);
      const pct = conTarifaChofer && chofer.porcentajeComision && Number(chofer.porcentajeComision) > 0 ? new Decimal(chofer.porcentajeComision.toString()) : null;
      const km = f.km ? Number(numeroPlanilla(f.km)) : null;
      const estado = unidad ? "FINALIZADO" : "PENDIENTE";
      const viaje = await tx.viaje.create({ data: {
        fecha: new Date(`${f.fecha}T00:00:00.000Z`), estado,
        clienteId: await buscarOCrear("cliente", f.cliente),
        origenId: await buscarOCrear("lugar", f.origen ?? ORIGEN_SIN_ESPECIFICAR),
        destinoId: await buscarOCrear("lugar", f.destino ?? DESTINO_SIN_ESPECIFICAR),
        productoId: f.producto ? await buscarOCrear("producto", f.producto) : null,
        toneladas: tn, toneladasDestino: tn, kmReales: km, kmCargados: km,
        unidadId: unidad?.id ?? null, camionId: unidad?.camionId ?? null, acopladoId: unidad?.acopladoId ?? null, choferId: chofer.id,
        tarifaModalidad: tarifa ? "POR_TONELADA" : null, tarifaValor: tarifa, importe: importe.toString(),
        tarifaChoferModalidad: conTarifaChofer ? "POR_TONELADA" : null, tarifaChoferValor: conTarifaChofer ? tarifa : null, importeChofer: importeChofer.toString(),
        comisionBase: conTarifaChofer ? PORCENTAJE_TARIFA : null, comisionValor: pct?.toString() ?? null, comisionImporte: comisionSobreTarifa(importeChofer, pct).toString(),
        cartaPorte: f.cartaPorte, observaciones: f.observaciones, retornoEstado: "NO_APLICA", tipoTransporte: "PROPIO",
        mercaderiaPropia: !!f.campoId, campoId: f.campoId ?? null, loteId: f.loteId ?? null, mermaPorcentaje: f.mermaPorcentaje ?? null, toneladasNetas: f.toneladasNetas ?? null,
      } });
      await aprenderDistancia(tx, viaje.origenId, viaje.destinoId, km, usuarioId); // FB-100: km del recorrido
      await tx.historialEstadoViaje.create({ data: { viajeId: viaje.id, estado, usuarioId, observacion: unidad ? "Importado desde planilla (viaje ya realizado)" : "Importado desde planilla: falta asignar la unidad" } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", registroId: viaje.id, despues: { ...viaje, origen: "importación" } }, tx);
      r.viajes++;
      if (unidad) r.finalizados++; else r.pendientes++;
    }
    r.desde = orden[0]?.fecha ?? null;
    r.hasta = orden.at(-1)?.fecha ?? null;
    return { ok: true as const, r };
  }, { timeout: 180000, maxWait: 20000 });
}
