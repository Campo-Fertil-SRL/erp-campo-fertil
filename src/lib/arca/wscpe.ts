// FB-285: consultas al servicio de Carta de Porte Electrónica de ARCA (WSCPE). Solo consultas: no se emite ni se
// modifica ninguna carta de porte desde el ERP.
import { promises as fs } from "node:fs";
import { ambienteArca, archivos, soloDigitos, URLS, type Ambiente } from "./config";
import { obtenerTicket } from "./wsaa";
import { respuestaSoap, sobre, transporte } from "./soap";
import { buscar, hijos, texto, type NodoXml } from "./xml";

const NS = "https://serviciosjava.afip.gob.ar/wscpe/";

export const ESTADOS_CPE: Record<string, string> = {
  AC: "Activa", AN: "Anulada", BR: "Borrador", CF: "Activa, con arribo confirmado", CN: "Confirmada (descargada)", CO: "Activa con contingencia",
  DE: "Desactivada", RE: "Rechazada", PA: "Pendiente de aceptación del productor", AP: "Anulada por el productor", DD: "Descargada en destino",
};

/** Carta de porte automotor tal como la devuelve ARCA (kilos en kg; CUIT solo dígitos). */
export interface CartaPorteArca {
  ctg: string; tipo: number | null; sucursal: number | null; nroOrden: number | null;
  estado: string | null; estadoNombre: string; fechaEmision: string | null; fechaInicioEstado: string | null; fechaVencimiento: string | null;
  observaciones: string | null;
  origen: { cuit: string | null; codProvincia: number | null; codLocalidad: number | null; planta: number | null; domicilio: string | null; renspa: string | null };
  cuitRemitenteComercialProductor: string | null;
  intervinientes: Record<string, string | null>;
  carga: { codGrano: number | null; cosecha: number | null; pesoBruto: number | null; pesoTara: number | null; neto: number | null; pesoBrutoDescarga: number | null; pesoTaraDescarga: number | null; netoDescarga: number | null };
  destino: { cuit: string | null; codProvincia: number | null; codLocalidad: number | null; planta: number | null; domicilio: string | null; observaciones: string | null };
  cuitDestinatario: string | null;
  transporte: { cuitTransportista: string | null; dominios: string[]; fechaHoraPartida: string | null; km: number | null; cuitChofer: string | null; tarifa: number | null; cuitPagadorFlete: string | null; turno: string | null };
  /** PDF de la carta de porte en base64, si ARCA lo mandó */
  pdf: string | null;
  /** FB-429: todo lo que devolvió ARCA, campo por campo (sección › campo, valor), sin el PDF */
  todo: [string, string][];
}

/** FB-429: nombres en castellano de los campos de la carta de porte de ARCA (los demás se muestran con su nombre). */
export const NOMBRES_CAMPOS_CPE: Record<string, string> = {
  cabecera: "Cabecera", origen: "Origen", destino: "Destino", destinatario: "Destinatario", datosCarga: "Carga", transporte: "Transporte", intervinientes: "Intervinientes", retiroProductor: "Retiro del productor",
  tipoCartaPorte: "Tipo de carta de porte", sucursal: "Sucursal", nroOrden: "N° de orden", nroCTG: "CTG", fechaEmision: "Fecha de emisión", estado: "Estado", fechaInicioEstado: "Desde (estado)", fechaVencimiento: "Vencimiento", observaciones: "Observaciones",
  cuit: "CUIT", codProvincia: "Provincia (código)", codLocalidad: "Localidad (código)", planta: "Planta", domicilio: "Domicilio", domicilioDestino: "Domicilio de destino", nroRenspa: "RENSPA", plantaObservaciones: "Observaciones de la planta", esDestinoCampo: "Destino a campo",
  codGrano: "Grano (código)", cosecha: "Cosecha", pesoBruto: "Peso bruto (origen)", pesoTara: "Tara (origen)", pesoBrutoDescarga: "Peso bruto (descarga)", pesoTaraDescarga: "Tara (descarga)",
  cuitTransportista: "Transportista (CUIT)", dominio: "Patente", fechaHoraPartida: "Partida", kmRecorrer: "Km a recorrer", cuitChofer: "Chofer (CUIT)", tarifa: "Tarifa", cuitPagadorFlete: "Pagador del flete (CUIT)", codigoTurno: "Turno", mercaderiaFumigada: "Mercadería fumigada", cuitIntermediarioFlete: "Intermediario del flete (CUIT)",
  cuitRemitenteComercialProductor: "Remitente comercial productor (CUIT)", cuitRemitenteComercialVentaPrimaria: "Remitente comercial venta primaria (CUIT)", cuitRemitenteComercialVentaSecundaria: "Remitente comercial venta secundaria (CUIT)",
  cuitRemitenteComercialVentaSecundaria2: "Remitente comercial venta secundaria 2 (CUIT)", cuitMercadoATermino: "Mercado a término (CUIT)", cuitCorredorVentaPrimaria: "Corredor venta primaria (CUIT)", cuitCorredorVentaSecundaria: "Corredor venta secundaria (CUIT)",
  cuitRepresentanteEntregador: "Representante entregador (CUIT)", cuitRepresentanteRecibidor: "Representante recibidor (CUIT)", correspondeRetiroProductor: "Corresponde retiro del productor", esSolicitanteCampo: "El solicitante es campo",
};

/** Todos los datos (hojas) de la respuesta, con su sección. */
function aplanar(n: NodoXml, camino: string[] = [], out: [string, string][] = []) {
  for (const h of n.c) {
    if (h.n === "pdf") continue;
    if (h.c.length) aplanar(h, [...camino, h.n], out);
    else if (h.t.trim()) out.push([[...camino, h.n].map((x) => NOMBRES_CAMPOS_CPE[x] ?? x).join(" › "), h.t.trim()]);
  }
  return out;
}

const num = (x: string | null) => (x === null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const cuit = (x: string | null) => (x && Number(x) > 0 ? soloDigitos(x) : null);
const resta = (a: number | null, b: number | null) => (a !== null && b !== null ? a - b : null);

export class ErrorArca extends Error { constructor(public codigos: string[], mensaje: string) { super(mensaje); } }

function errores(resp: NodoXml | undefined) {
  const lista = hijos(buscar(resp, "errores"), "error").map((e) => ({ codigo: texto(e, "codigo") ?? "", descripcion: texto(e, "descripcion") ?? "" }));
  if (lista.length) throw new ErrorArca(lista.map((e) => e.codigo), lista.map((e) => `${e.descripcion}${e.codigo ? ` (código ${e.codigo})` : ""}`).join(" · "));
}

export function leerCartaPorte(resp: NodoXml): CartaPorteArca {
  const cab = buscar(resp, "cabecera"), ori = buscar(resp, "origen"), car = buscar(resp, "datosCarga"), des = buscar(resp, "destino"), tra = buscar(resp, "transporte"), itv = buscar(resp, "intervinientes");
  const estado = texto(cab, "estado");
  const bruto = num(texto(car, "pesoBruto")), tara = num(texto(car, "pesoTara")), brutoD = num(texto(car, "pesoBrutoDescarga")), taraD = num(texto(car, "pesoTaraDescarga"));
  return {
    ctg: texto(cab, "nroCTG") ?? "", tipo: num(texto(cab, "tipoCartaPorte")), sucursal: num(texto(cab, "sucursal")), nroOrden: num(texto(cab, "nroOrden")),
    estado, estadoNombre: estado ? ESTADOS_CPE[estado] ?? estado : "—",
    fechaEmision: texto(cab, "fechaEmision"), fechaInicioEstado: texto(cab, "fechaInicioEstado"), fechaVencimiento: texto(cab, "fechaVencimiento"), observaciones: texto(cab, "observaciones"),
    origen: { cuit: cuit(texto(ori, "cuit")), codProvincia: num(texto(ori, "codProvincia")), codLocalidad: num(texto(ori, "codLocalidad")), planta: num(texto(ori, "planta")), domicilio: texto(ori, "domicilio"), renspa: texto(ori, "nroRenspa") },
    cuitRemitenteComercialProductor: cuit(texto(buscar(resp, "retiroProductor"), "cuitRemitenteComercialProductor")),
    intervinientes: Object.fromEntries((itv?.c ?? []).map((h) => [h.n, cuit(h.t.trim())])),
    carga: { codGrano: num(texto(car, "codGrano")), cosecha: num(texto(car, "cosecha")), pesoBruto: bruto, pesoTara: tara, neto: resta(bruto, tara), pesoBrutoDescarga: brutoD, pesoTaraDescarga: taraD, netoDescarga: resta(brutoD, taraD) },
    destino: { cuit: cuit(texto(des, "cuit")), codProvincia: num(texto(des, "codProvincia")), codLocalidad: num(texto(des, "codLocalidad")), planta: num(texto(des, "planta")), domicilio: texto(des, "domicilioDestino"), observaciones: texto(des, "plantaObservaciones") },
    cuitDestinatario: cuit(texto(buscar(resp, "destinatario"), "cuit")),
    transporte: { cuitTransportista: cuit(texto(tra, "cuitTransportista")), dominios: hijos(tra, "dominio").map((d) => d.t.trim().toUpperCase()).filter(Boolean), fechaHoraPartida: texto(tra, "fechaHoraPartida"), km: num(texto(tra, "kmRecorrer")), cuitChofer: cuit(texto(tra, "cuitChofer")), tarifa: num(texto(tra, "tarifa")), cuitPagadorFlete: cuit(texto(tra, "cuitPagadorFlete")), turno: texto(tra, "codigoTurno") },
    pdf: texto(resp, "pdf"),
    todo: aplanar(resp),
  };
}

const auth = async (cuitRep: string, amb: Ambiente) => {
  const t = await obtenerTicket(cuitRep, "wscpe", amb);
  return `<auth><token>${t.token}</token><sign>${t.sign}</sign><cuitRepresentada>${soloDigitos(cuitRep)}</cuitRepresentada></auth>`;
};

/** Consulta una carta de porte automotor de granos por su CTG, en nombre de ese CUIT. */
export async function consultarCtg(cuitRep: string, ctg: string, amb: Ambiente = ambienteArca()): Promise<CartaPorteArca> {
  const nro = soloDigitos(ctg);
  if (!nro) throw new Error("Falta el número de CTG");
  const xml = await transporte.enviar(URLS[amb].wscpe, `${NS}consultarCPEAutomotor`,
    sobre(NS, `<ns:ConsultarCPEAutomotorReq>${await auth(cuitRep, amb)}<solicitud><nroCTG>${nro}</nroCTG></solicitud></ns:ConsultarCPEAutomotorReq>`));
  const resp = buscar(respuestaSoap(xml), "respuesta");
  errores(resp);
  if (!buscar(resp, "cabecera")) throw new ErrorArca([], `ARCA no encontró la carta de porte con CTG ${nro}`);
  return leerCartaPorte(resp!);
}

/** Tabla de granos de ARCA (código → nombre). Se guarda en el servidor y se renueva cada 30 días. */
export async function tiposGrano(cuitRep: string, amb: Ambiente = ambienteArca()): Promise<Record<string, string>> {
  const f = archivos(cuitRep, amb).ticket("granos").replace(/ta-\d+-granos/, "granos");
  const g = await fs.readFile(f, "utf8").then((x) => JSON.parse(x) as { fecha: string; granos: Record<string, string> }, () => null);
  if (g && Date.now() - new Date(g.fecha).getTime() < 30 * 86400000) return g.granos;
  const xml = await transporte.enviar(URLS[amb].wscpe, `${NS}consultarTiposGrano`, sobre(NS, `<ns:ConsultarTiposGranoReq>${await auth(cuitRep, amb)}</ns:ConsultarTiposGranoReq>`));
  const resp = buscar(respuestaSoap(xml), "respuesta");
  errores(resp);
  const granos = Object.fromEntries(hijos(resp, "grano").map((x) => [texto(x, "codigo") ?? "", texto(x, "descripcion") ?? ""]).filter(([c]) => c));
  await fs.writeFile(f, JSON.stringify({ fecha: new Date().toISOString(), granos }), { mode: 0o600 });
  return granos;
}

/** Prueba de conexión: autentica y trae la tabla de granos (no toca ninguna carta de porte). */
export async function probarConexion(cuitRep: string, amb: Ambiente = ambienteArca()) {
  const granos = await tiposGrano(cuitRep, amb);
  return { granos: Object.keys(granos).length };
}
