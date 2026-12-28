// FB-465: emitir, anular y confirmar cartas de porte automotor de granos en ARCA (WSCPE, manual v2.0.5), y las tablas
// que hacen falta para armarlas (provincias, localidades, plantas). El orden de los campos de cada pedido es el del
// manual: ARCA rechaza los pedidos con los campos en otro orden.
import { guardarArchivo, leerTexto } from "@/lib/archivosServidor";
import { ambienteArca, archivos, soloDigitos, URLS, type Ambiente } from "./config";
import { obtenerTicket } from "./wsaa";
import { respuestaSoap, sobre, transporte } from "./soap";
import { buscar, hijos, texto, type NodoXml } from "./xml";
import { ErrorArca, leerCartaPorte, type CartaPorteArca } from "./wscpe";

const NS = "https://serviciosjava.afip.gob.ar/wscpe/";
export const TIPO_CPE_AUTOMOTOR = 74;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tag = (n: string, v: string | number | boolean | null | undefined) => (v === null || v === undefined || v === "" ? "" : `<${n}>${esc(String(v))}</${n}>`);

function errores(resp: NodoXml | undefined) {
  const lista = hijos(buscar(resp, "errores"), "error").map((e) => ({ codigo: texto(e, "codigo") ?? "", descripcion: texto(e, "descripcion") ?? "" }))
    // el 550 es un error del PDF: la operación vale igual (manual 2.6)
    .filter((e) => e.codigo !== "550");
  if (lista.length) throw new ErrorArca(lista.map((e) => e.codigo), lista.map((e) => `${e.descripcion}${e.codigo ? ` (código ${e.codigo})` : ""}`).join(" · "));
}

async function auth(cuitRep: string, amb: Ambiente) {
  const t = await obtenerTicket(cuitRep, "wscpe", amb);
  return `<auth><token>${t.token}</token><sign>${t.sign}</sign><cuitRepresentada>${soloDigitos(cuitRep)}</cuitRepresentada></auth>`;
}

/** Manda un pedido al WSCPE y devuelve el nodo <respuesta> (con los errores de ARCA ya revisados). */
async function llamar(cuitRep: string, metodo: string, req: string, cuerpo: string, amb: Ambiente) {
  const xml = await transporte.enviar(URLS[amb].wscpe, `${NS}${metodo}`, sobre(NS, `<ns:${req}>${await auth(cuitRep, amb)}${cuerpo}</ns:${req}>`));
  const resp = buscar(respuestaSoap(xml), "respuesta");
  errores(resp);
  return resp;
}

// ───────────── Tablas (provincias y localidades se guardan 30 días en el servidor) ─────────────
type Item = { codigo: number; descripcion: string };
async function conCache<T>(cuitRep: string, amb: Ambiente, nombre: string, traer: () => Promise<T>): Promise<T> {
  // FB-453: en el almacenamiento del servidor (disco en el VPS, la base en Vercel)
  const f = `${archivos(cuitRep, amb).clave.replace(/\/[^/]+$/, "")}/${nombre}`;
  const g = await leerTexto(f).then((x) => (x ? (JSON.parse(x) as { fecha: string; datos: T }) : null), () => null);
  if (g && Date.now() - new Date(g.fecha).getTime() < 30 * 86400000) return g.datos;
  const datos = await traer();
  await guardarArchivo(f, JSON.stringify({ fecha: new Date().toISOString(), datos })).catch(() => undefined);
  return datos;
}
const items = (resp: NodoXml | undefined, n: string): Item[] => hijos(resp, n).map((x) => ({ codigo: Number(texto(x, "codigo")), descripcion: texto(x, "descripcion") ?? "" })).filter((x) => Number.isFinite(x.codigo));

export const provincias = (cuitRep: string, amb: Ambiente = ambienteArca()) =>
  conCache(cuitRep, amb, "provincias.json", async () => items(await llamar(cuitRep, "consultarProvincias", "ConsultarProvinciasReq", "", amb), "provincia"));

export const localidadesPorProvincia = (cuitRep: string, codProvincia: number, amb: Ambiente = ambienteArca()) =>
  conCache(cuitRep, amb, `localidades-${codProvincia}.json`, async () => items(await llamar(cuitRep, "consultarLocalidadesPorProvincia", "ConsultarLocalidadesPorProvinciaReq", `<solicitud><codProvincia>${codProvincia}</codProvincia></solicitud>`, amb), "localidad"));

/** Localidades del productor declaradas en SISA (origen o destino «campo»). */
export async function localidadesProductor(cuitRep: string, cuit: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "consultarLocalidadesProductor", "ConsultarLocalidadesProductorReq", `<solicitud><cuit>${soloDigitos(cuit)}</cuit></solicitud>`, amb);
  return hijos(r, "localidad").map((x) => ({ codigo: Number(texto(x, "codigo")), descripcion: texto(x, "descripcion") ?? "" })).filter((x) => Number.isFinite(x.codigo));
}

/** Plantas activas de un CUIT (la planta de origen propia o la de destino del comprador). */
export async function plantas(cuitRep: string, cuit: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "consultarPlantas", "ConsultarPlantasReq", `<solicitud><cuit>${soloDigitos(cuit)}</cuit></solicitud>`, amb);
  return hijos(r, "planta").map((x) => ({ nroPlanta: Number(texto(x, "nroPlanta")), codProvincia: Number(texto(x, "codProvincia")), codLocalidad: Number(texto(x, "codLocalidad")), ubicacion: texto(x, "ubicacionGeoreferencial") })).filter((x) => Number.isFinite(x.nroPlanta));
}

/** FB-467: las cartas de porte que llegan a una planta (como destino), por fecha de partida (hasta 3 días). */
export async function cpePorDestino(cuitRep: string, planta: number, desde: string, hasta: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "consultarCPEPorDestino", "ConsultarCPEPorDestinoReq", `<solicitud><planta>${planta}</planta><fechaPartidaDesde>${desde}</fechaPartidaDesde><fechaPartidaHasta>${hasta}</fechaPartidaHasta><tipoCartaPorte>${TIPO_CPE_AUTOMOTOR}</tipoCartaPorte></solicitud>`, amb);
  return hijos(r, "cartaPorte").map((x) => ({ ctg: texto(x, "nroCTG") ?? "", fechaPartida: texto(x, "fechaPartida"), estado: texto(x, "estado") ?? "" })).filter((x) => x.ctg);
}

export async function ultimoNroOrden(cuitRep: string, sucursal: number, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "consultarUltNroOrden", "ConsultarUltNroOrdenReq", `<solicitud><sucursal>${sucursal}</sucursal><tipoCPE>${TIPO_CPE_AUTOMOTOR}</tipoCPE></solicitud>`, amb);
  return Number(texto(r, "nroOrden") ?? "0") || 0;
}

// ───────────── Emisión ─────────────
export const INTERVINIENTES = [
  ["cuitRemitenteComercialVentaPrimaria", "Remitente comercial venta primaria"], ["cuitRemitenteComercialVentaSecundaria", "Remitente comercial venta secundaria"],
  ["cuitRemitenteComercialVentaSecundaria2", "Remitente comercial venta secundaria 2"], ["cuitMercadoATermino", "Mercado a término"],
  ["cuitCorredorVentaPrimaria", "Corredor venta primaria"], ["cuitCorredorVentaSecundaria", "Corredor venta secundaria"],
  ["cuitRepresentanteEntregador", "Representante entregador"], ["cuitRepresentanteRecibidor", "Representante recibidor"],
] as const;
export type ClaveInterviniente = (typeof INTERVINIENTES)[number][0];

/** Lo que se carga para emitir (CUIT solo dígitos, kilos enteros). */
export interface SolicitudCpe {
  cuitSolicitante: string;
  origen: { tipo: "PLANTA"; codProvincia: number; codLocalidad: number; planta: number } | { tipo: "CAMPO"; codProvincia: number; codLocalidad: number };
  correspondeRetiroProductor: boolean; cuitRemitenteComercialProductor?: string | null;
  intervinientes: Partial<Record<ClaveInterviniente, string>>;
  carga: { codGrano: number; cosecha: number; pesoBruto: number; pesoTara: number };
  destino: { cuit: string; esDestinoCampo: boolean; codProvincia: number; codLocalidad: number; planta?: number | null };
  cuitDestinatario: string;
  transporte: { cuitTransportista: string; dominios: string[]; fechaHoraPartida: string; km: number; codigoTurno?: string | null; cuitChofer: string; tarifa?: number | null; cuitPagadorFlete: string; cuitIntermediarioFlete?: string | null; noFumigada: boolean };
  observaciones?: string | null;
}

/** El cuerpo de autorizarCPEAutomotor, en el orden del manual. */
export function xmlSolicitud(s: SolicitudCpe, sucursal: number, nroOrden: number) {
  const o = s.origen;
  const origen = o.tipo === "PLANTA"
    ? `<operador>${tag("codProvincia", o.codProvincia)}${tag("codLocalidad", o.codLocalidad)}${tag("planta", o.planta)}</operador>`
    : `<productor>${tag("codProvincia", o.codProvincia)}${tag("codLocalidad", o.codLocalidad)}</productor>`;
  const itv = INTERVINIENTES.map(([k]) => tag(k, s.intervinientes[k] ? soloDigitos(s.intervinientes[k]) : null)).join("");
  const t = s.transporte;
  return `<solicitud>`
    + `<cabecera>${tag("tipoCP", TIPO_CPE_AUTOMOTOR)}${tag("cuitSolicitante", soloDigitos(s.cuitSolicitante))}${tag("sucursal", sucursal)}${tag("nroOrden", nroOrden)}</cabecera>`
    + `<origen>${origen}</origen>`
    + tag("correspondeRetiroProductor", s.correspondeRetiroProductor) + tag("esSolicitanteCampo", o.tipo === "CAMPO")
    + (s.correspondeRetiroProductor && s.cuitRemitenteComercialProductor ? `<retiroProductor>${tag("cuitRemitenteComercialProductor", soloDigitos(s.cuitRemitenteComercialProductor))}</retiroProductor>` : "")
    + (itv ? `<intervinientes>${itv}</intervinientes>` : "")
    + `<datosCarga>${tag("codGrano", s.carga.codGrano)}${tag("cosecha", s.carga.cosecha)}${tag("pesoBruto", s.carga.pesoBruto)}${tag("pesoTara", s.carga.pesoTara)}</datosCarga>`
    + `<destino>${tag("cuit", soloDigitos(s.destino.cuit))}${tag("esDestinoCampo", s.destino.esDestinoCampo)}${tag("codProvincia", s.destino.codProvincia)}${tag("codLocalidad", s.destino.codLocalidad)}${tag("planta", s.destino.planta ?? null)}</destino>`
    + `<destinatario>${tag("cuit", soloDigitos(s.cuitDestinatario))}</destinatario>`
    + `<transporte>${tag("cuitTransportista", soloDigitos(t.cuitTransportista))}${t.dominios.map((d) => tag("dominio", d.toUpperCase())).join("")}${tag("fechaHoraPartida", t.fechaHoraPartida)}${tag("kmRecorrer", t.km)}${tag("codigoTurno", t.codigoTurno)}${tag("cuitChofer", soloDigitos(t.cuitChofer))}${tag("tarifa", t.tarifa)}${tag("cuitPagadorFlete", soloDigitos(t.cuitPagadorFlete))}${tag("cuitIntermediarioFlete", t.cuitIntermediarioFlete ? soloDigitos(t.cuitIntermediarioFlete) : null)}${tag("mercaderiaFumigada", t.noFumigada)}</transporte>`
    + tag("observaciones", s.observaciones?.trim().slice(0, 1000))
    + `</solicitud>`;
}

/** Pide la carta de porte; devuelve lo que autorizó ARCA (con el CTG y el PDF). */
export async function autorizarCpeAutomotor(cuitRep: string, s: SolicitudCpe, sucursal: number, nroOrden: number, amb: Ambiente = ambienteArca()): Promise<CartaPorteArca> {
  const r = await llamar(cuitRep, "autorizarCPEAutomotor", "AutorizarCPEAutomotorReq", xmlSolicitud(s, sucursal, nroOrden), amb);
  if (!buscar(r, "cabecera")) throw new ErrorArca([], "ARCA no devolvió la carta de porte emitida");
  return leerCartaPorte(r!);
}

const cartaPorte = (sucursal: number, nroOrden: number) => `<cartaPorte><tipoCPE>${TIPO_CPE_AUTOMOTOR}</tipoCPE><sucursal>${sucursal}</sucursal><nroOrden>${nroOrden}</nroOrden></cartaPorte>`;

/** La carta de porte de ese número de orden (null si ARCA no la tiene). Sirve para saber si se emitió cuando se cortó. */
export async function consultarPorOrden(cuitRep: string, cuitSolicitante: string, sucursal: number, nroOrden: number, amb: Ambiente = ambienteArca()): Promise<CartaPorteArca | null> {
  try {
    const r = await llamar(cuitRep, "consultarCPEAutomotor", "ConsultarCPEAutomotorReq", `<solicitud><cuitSolicitante>${soloDigitos(cuitSolicitante)}</cuitSolicitante>${cartaPorte(sucursal, nroOrden)}</solicitud>`, amb);
    return buscar(r, "cabecera") ? leerCartaPorte(r!) : null;
  } catch (e) {
    if (e instanceof ErrorArca) return null; // ARCA dice que no existe
    throw e;
  }
}

export const MOTIVOS_ANULACION: Record<string, string> = { "1": "Siniestro", "2": "Pérdida de la carga", "3": "Otro" };

export async function anularCpe(cuitRep: string, sucursal: number, nroOrden: number, motivo: string, observaciones: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "anularCPE", "AnularCPEReq", `<solicitud>${cartaPorte(sucursal, nroOrden)}${tag("anulacionMotivo", motivo)}${tag("anulacionObservaciones", observaciones.trim().slice(0, 300))}</solicitud>`, amb);
  return texto(buscar(r, "cabecera"), "estado") ?? "AN";
}

// ───────────── Confirmaciones (las hace el destinatario) ─────────────
export async function confirmarArribo(cuitRep: string, cuitSolicitante: string, sucursal: number, nroOrden: number, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "confirmarArriboCPE", "ConfirmarArriboCPEReq", `<solicitud><cuitSolicitante>${soloDigitos(cuitSolicitante)}</cuitSolicitante>${cartaPorte(sucursal, nroOrden)}</solicitud>`, amb);
  return texto(buscar(r, "cabecera"), "estado") ?? "CF";
}

export async function confirmacionDefinitiva(cuitRep: string, cuitSolicitante: string, sucursal: number, nroOrden: number, pesoBrutoDescarga: number, pesoTaraDescarga: number, cuitRepresentanteRecibidor?: string | null, amb: Ambiente = ambienteArca()) {
  const itv = cuitRepresentanteRecibidor ? `<intervinientes>${tag("cuitRepresentanteRecibidor", soloDigitos(cuitRepresentanteRecibidor))}</intervinientes>` : "";
  const r = await llamar(cuitRep, "confirmacionDefinitivaCPEAutomotor", "ConfirmacionDefinitivaCPEAutomotorReq",
    `<solicitud><cuitSolicitante>${soloDigitos(cuitSolicitante)}</cuitSolicitante>${cartaPorte(sucursal, nroOrden)}${itv}${tag("pesoBrutoDescarga", pesoBrutoDescarga)}${tag("pesoTaraDescarga", pesoTaraDescarga)}</solicitud>`, amb);
  return texto(buscar(r, "cabecera"), "estado") ?? "CN";
}
