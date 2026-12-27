// FB-469: certificación electrónica de granos en ARCA (WSLPG, métodos cg*): certificado de depósito (primaria, sobre
// las cartas de porte con confirmación definitiva), retiro, transferencia y certificados preexistentes (F.1116/A en
// papel), con su consulta, PDF, calidad y anulación. El orden de los campos de cada pedido es el de la xsd:sequence
// del WSDL de ARCA: con los campos en otro orden, ARCA rechaza el pedido.
import { promises as fs } from "node:fs";
import path from "node:path";
import { ambienteArca, archivos, soloDigitos, URLS, type Ambiente } from "./config";
import { obtenerTicket } from "./wsaa";
import { respuestaSoap, sobre, transporte } from "./soap";
import { buscar, hijos, texto, type NodoXml } from "./xml";
import { ErrorArca } from "./wscpe";

const NS = "http://serviciosjava.afip.gob.ar/wslpg/";
/** Sin datos para esa búsqueda (manual WSLPG 1.7): no es un error en las listas. */
export const SIN_REGISTROS = "600";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tag = (n: string, v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "" : `<${n}>${esc(String(v))}</${n}>`);
const num = (t: string | null) => (t === null || t === "" || !Number.isFinite(Number(t)) ? null : Number(t));
/** Importes con 2 decimales y punto (NumeroZ_8_2). */
const i2 = (n: number | null | undefined) => (n === null || n === undefined ? "0" : (Math.round(n * 100) / 100).toFixed(2));

function errores(resp: NodoXml | undefined) {
  const lista = ["errores", "erroresFormato"].flatMap((c) => hijos(buscar(resp, c), "error"))
    .map((e) => ({ codigo: texto(e, "codigo") ?? "", descripcion: texto(e, "descripcion") ?? texto(e, "msg") ?? "Error de ARCA" }))
    // 1021: no se pudo generar el PDF; la operación vale igual
    .filter((e) => e.codigo !== "1021" && e.codigo !== "0");
  if (lista.length) throw new ErrorArca(lista.map((e) => e.codigo), lista.map((e) => `${e.descripcion}${e.codigo ? ` (código ${e.codigo})` : ""}`).join(" · "));
}

async function auth(cuitRep: string, amb: Ambiente) {
  const t = await obtenerTicket(cuitRep, "wslpg", amb);
  return `<auth><token>${t.token}</token><sign>${t.sign}</sign><cuit>${soloDigitos(cuitRep)}</cuit></auth>`;
}

/** Manda un pedido al WSLPG y devuelve <oReturn> (con los errores de ARCA ya revisados, salvo `sinRegistros`). */
async function llamar(cuitRep: string, metodo: string, req: string, cuerpo: string, amb: Ambiente, o: { lista?: boolean } = {}) {
  const xml = await transporte.enviar(URLS[amb].wslpg, `${NS}${metodo}`, sobre(NS, `<ns:${req}>${await auth(cuitRep, amb)}${cuerpo}</ns:${req}>`));
  const body = buscar(respuestaSoap(xml), "Body");
  const resp = buscar(body, "oReturn") ?? body?.c[0];
  try { errores(resp); } catch (e) {
    if (o.lista && e instanceof ErrorArca && e.codigos.every((c) => c === SIN_REGISTROS)) return undefined;
    throw e;
  }
  return resp;
}

const codigosDescripcion = (n: NodoXml | undefined) => (n?.c ?? []).flatMap((x) => (x.n === "codigoDescripcion" || x.n === "gradoEnt" ? [x] : x.c.filter((y) => y.n === "codigoDescripcion")))
  .map((x) => ({ codigo: texto(x, "codigo") ?? "", descripcion: texto(x, "descripcion") ?? "" })).filter((x) => x.codigo);

// ───────────── Tablas (se guardan 30 días en el servidor) ─────────────
async function conCache<T>(cuitRep: string, amb: Ambiente, nombre: string, traer: () => Promise<T>): Promise<T> {
  const f = path.join(path.dirname(archivos(cuitRep, amb).clave), nombre);
  const g = await fs.readFile(f, "utf8").then((x) => JSON.parse(x) as { fecha: string; datos: T }, () => null);
  if (g && Date.now() - new Date(g.fecha).getTime() < 30 * 86400000) return g.datos;
  const datos = await traer();
  await fs.mkdir(path.dirname(f), { recursive: true, mode: 0o700 }).catch(() => undefined);
  await fs.writeFile(f, JSON.stringify({ fecha: new Date().toISOString(), datos }), { mode: 0o600 }).catch(() => undefined);
  return datos;
}

/** Actividades del CUIT en el RUCA (la de depositario va en cada certificado). Sin caché: cambia al habilitarse. */
export async function actividades(cuitRep: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "tipoActividadRepresentadoConsultar", "tipoActividadRepresentadoReq", "", amb, { lista: true });
  return codigosDescripcion(buscar(r, "tiposActividad"));
}
export const granosLpg = (cuitRep: string, amb: Ambiente = ambienteArca()) => conCache(cuitRep, amb, "lpg-granos.json", async () => {
  const r = await llamar(cuitRep, "tipoGranoConsultar", "tipoGranoReq", "", amb, { lista: true });
  return codigosDescripcion(buscar(r, "granos"));
});
export async function campanias(cuitRep: string, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "campaniasConsultar", "campaniaReq", "", amb, { lista: true });
  return codigosDescripcion(buscar(r, "campanias"));
}

// ───────────── Búsquedas ─────────────
export interface CtgCertificable { ctg: string; tipoCtg: string | null; nroCartaPorte: string | null; kilos: number; fechaConfirmacion: string | null; codGrano: number | null; campania: number | null; nroPlanta: number | null; cuitRemitenteComercial: string | null; cuitCertifica: string | null }

/** Las cartas de porte con confirmación definitiva que se pueden incluir en un certificado de depósito. */
export async function buscarCtg(cuitRep: string, x: { cuitDepositante: string; codGrano: number; campania: number; nroPlanta?: number | null; desde?: string | null; hasta?: string | null }, amb: Ambiente = ambienteArca()): Promise<CtgCertificable[]> {
  const cuerpo = `${tag("tipoCertificado", "P")}${tag("cuitDepositante", soloDigitos(x.cuitDepositante))}${tag("nroPlanta", x.nroPlanta)}${tag("codGrano", x.codGrano)}${tag("campania", x.campania)}${tag("fechaConfirmacionCtgDes", x.desde)}${tag("fechaConfirmacionCtgHas", x.hasta)}`;
  const r = await llamar(cuitRep, "cgBuscarCtg", "cgBuscarCtgReq", cuerpo, amb, { lista: true });
  return hijos(r, "ctg").map((c) => ({
    ctg: texto(c, "nroCtg") ?? "", tipoCtg: texto(c, "tipoCtg"), nroCartaPorte: texto(c, "nroCartaPorte"), kilos: num(texto(c, "kilosConfirmados")) ?? 0,
    fechaConfirmacion: texto(c, "fechaConfirmacionCtg"), codGrano: num(texto(c, "codGrano")), campania: num(texto(c, "campania")), nroPlanta: num(texto(c, "nroPlanta")),
    cuitRemitenteComercial: texto(c, "cuitRemitenteComercial"), cuitCertifica: texto(c, "cuitCertifica"),
  })).filter((c) => c.ctg);
}

export interface CertificadoConSaldo { coe: string; tipo: string | null; campania: number | null; cuitDepositante: string | null; cuitDepositario: string | null; nroPlanta: number | null; kilosDisponibles: number; codGrano: number | null }

/** Certificados de depósito de un depositante con saldo para retirar o transferir. */
export async function certificadosConSaldo(cuitRep: string, x: { cuitDepositante: string; codGrano: number; campania: number }, amb: Ambiente = ambienteArca()): Promise<CertificadoConSaldo[]> {
  const cuerpo = `${tag("cuitDepositante", soloDigitos(x.cuitDepositante))}${tag("codGrano", x.codGrano)}${tag("campania", x.campania)}`;
  const r = await llamar(cuitRep, "cgBuscarCertConSaldoDisponible", "cgBuscarCertConSaldoDisponibleReq", cuerpo, amb, { lista: true });
  return hijos(r, "certificado").map((c) => ({
    coe: texto(c, "coe") ?? "", tipo: texto(c, "tipoCertificado"), campania: num(texto(c, "campania")), cuitDepositante: texto(c, "cuitDepositante"), cuitDepositario: texto(c, "cuitDepositario"),
    nroPlanta: num(texto(c, "nroPlanta")), kilosDisponibles: num(texto(c, "kilosDisponibles")) ?? 0, codGrano: num(texto(c, "codGrano")),
  })).filter((c) => c.coe);
}

// ───────────── Certificación ─────────────
export interface CtgCertificado {
  ctg: string; nroCartaPorte: string; pesoNeto: number;
  humedad: number; importeSecado: number; mermaSecado: number; tarifaSecado: number; importeZarandeo: number; mermaZarandeo: number; tarifaZarandeo: number;
}
/** FB-475: rubro del análisis (peso hectolítrico, proteínas…): bonificación (B) o rebaja (R), con su % y su importe. */
export interface RubroCalidad { descripcion: string; tipo: "B" | "R"; porcentaje: number; valor: number }
export interface CalidadCg { analisisMuestra: number; nroBoletin: number; codGrado: string | null; valorGrado: number | null; valorContProteico: number; valorFactor: number | null; rubros?: RubroCalidad[] }

export interface SolicitudCertificado {
  tipo: "P" | "R" | "T" | "E";
  ptoEmision: number; iibbDepositario: string;
  titularGrano: "P" | "T"; cuitDepositante: string | null; iibbDepositante: string | null;
  codGrano: number; campania: number; cuitCorredor: string | null; datosAdicionales: string | null;
  primaria?: {
    actividad: number; ctgs: CtgCertificado[]; descripcionTipoGrano: string;
    montoAlmacenaje: number; montoAcarreo: number; montoGastosGenerales: number; montoZarandeo: number;
    secadoDe: number; secadoA: number; montoSecado: number; montoPorPuntoExceso: number; montoOtros: number;
    calidad: CalidadCg | null; mermaVolatil: number; formaDePago: string | null;
  };
  retiroTransferencia?: { coeDeposito: string; kilos: number; actividad: number; cuitReceptor: string | null; nroCartaPorte: string | null; ctg: string | null; causaJudicial: string | null };
  preexistente?: { nroPlanta: number; tipo: number; nro: string; cac: string; fecha: string; kilos: number };
}

export const xmlCalidad = (c: CalidadCg) =>
  `<calidad>${tag("analisisMuestra", c.analisisMuestra)}${tag("nroBoletin", c.nroBoletin)}${tag("codGrado", c.codGrado)}${tag("valorGrado", c.valorGrado)}${tag("valorContProteico", i2(c.valorContProteico))}${tag("valorFactor", c.valorFactor)}${(c.rubros ?? []).map((r) => `<detalleMuestraAnalisis>${tag("descripcionRubro", r.descripcion.slice(0, 400))}${tag("tipoRubro", r.tipo)}${tag("porcentaje", i2(r.porcentaje))}${tag("valor", i2(r.valor))}</detalleMuestraAnalisis>`).join("")}</calidad>`;

/** El cuerpo de cgAutorizar, con el bloque del tipo de certificado. */
export function xmlCertificado(s: SolicitudCertificado, nroOrden: number) {
  const cab = `<cabecera>${tag("tipoCertificado", s.tipo)}${tag("ptoEmision", s.ptoEmision)}${tag("nroOrden", nroOrden)}${tag("nroIngBrutoDepositario", soloDigitos(s.iibbDepositario))}${tag("titularGrano", s.titularGrano)}${tag("cuitDepositante", s.cuitDepositante)}${tag("nroIngBrutoDepositante", s.iibbDepositante ? soloDigitos(s.iibbDepositante) : null)}${tag("codGrano", s.codGrano)}${tag("campania", s.campania)}${tag("cuitCorredor", s.cuitCorredor ?? "0")}${tag("datosAdicionales", s.datosAdicionales)}</cabecera>`;
  let bloque = "";
  if (s.tipo === "P" && s.primaria) {
    const p = s.primaria;
    const ctgs = p.ctgs.map((c) => `<ctg>${tag("nroCTG", c.ctg)}${tag("nroCartaDePorte", c.nroCartaPorte || c.ctg)}${tag("pesoNetoConfirmadoDefinitivo", i2(c.pesoNeto))}${tag("porcentajeSecadoHumedad", i2(c.humedad))}${tag("importeSecado", i2(c.importeSecado))}${tag("pesoNetoMermaSecado", i2(c.mermaSecado))}${tag("tarifaSecado", i2(c.tarifaSecado))}${tag("importeZarandeo", i2(c.importeZarandeo))}${tag("pesoNetoMermaZarandeo", i2(c.mermaZarandeo))}${tag("tarifaZarandeo", i2(c.tarifaZarandeo))}</ctg>`).join("");
    bloque = `<primaria>${tag("nroActDepositario", p.actividad)}${ctgs}${tag("descripcionTipoGrano", p.descripcionTipoGrano.slice(0, 20))}${tag("montoAlmacenaje", i2(p.montoAlmacenaje))}${tag("montoAcarreo", i2(p.montoAcarreo))}${tag("montoGastosGenerales", i2(p.montoGastosGenerales))}${tag("montoZarandeo", i2(p.montoZarandeo))}${tag("porcentajeSecadoDe", i2(p.secadoDe))}${tag("porcentajeSecadoA", i2(p.secadoA))}${tag("montoSecado", i2(p.montoSecado))}${tag("montoPorCadaPuntoExceso", i2(p.montoPorPuntoExceso))}${tag("montoOtros", i2(p.montoOtros))}${p.calidad ? xmlCalidad(p.calidad) : ""}${tag("pesoNetoMermaVolatil", i2(p.mermaVolatil))}${tag("serviciosFormaDePago", p.formaDePago)}</primaria>`;
  } else if ((s.tipo === "R" || s.tipo === "T") && s.retiroTransferencia) {
    const r = s.retiroTransferencia;
    bloque = `<retiroTransferencia><certificadoDeposito>${tag("coeCertificadoDeposito", r.coeDeposito)}${tag("pesoNeto", Math.round(r.kilos))}</certificadoDeposito>${tag("nroActDepositario", r.actividad)}${tag("cuitReceptor", r.cuitReceptor)}${tag("nroCartaPorteAUtilizar", r.nroCartaPorte)}${tag("nroCTG", r.ctg)}${tag("descripcionCausaJudicial", r.causaJudicial)}</retiroTransferencia>`;
  } else if (s.tipo === "E" && s.preexistente) {
    const e = s.preexistente;
    bloque = `<preexistente>${tag("nroPlanta", e.nroPlanta)}${tag("tipoCertificadoDepositoPreexistente", e.tipo)}${tag("nroCertificadoDepositoPreexistente", soloDigitos(e.nro))}${tag("cacCertificadoDepositoPreexistente", soloDigitos(e.cac))}${tag("fechaEmisionCertificadoDepositoPreexistente", e.fecha)}${tag("pesoNeto", e.kilos.toFixed(3))}</preexistente>`;
  }
  return cab + bloque;
}

export interface CertificacionArca {
  coe: string; ptoEmision: number | null; nroOrden: number | null; estado: string | null; fecha: string | null;
  pesoNeto: number | null; servicioTotal: number | null; kilosDisponible: number | null; pdf: string | null; eventos: string[];
}

function leerCertificacion(r: NodoXml | undefined): CertificacionArca | null {
  const a = buscar(r, "autorizacion");
  const coe = texto(a, "coe");
  if (!coe) return null;
  return {
    coe, ptoEmision: num(texto(a, "ptoEmision")), nroOrden: num(texto(a, "nroOrden")), estado: texto(a, "estado"), fecha: texto(a, "fechaCertificacion"),
    pesoNeto: num(texto(buscar(a, "pesosResumen"), "pesoNetoCertificado")), servicioTotal: num(texto(buscar(a, "serviciosResumen"), "servicioTotal")),
    kilosDisponible: num(texto(r, "kilosDisponible")), pdf: texto(r, "pdf"),
    eventos: hijos(buscar(r, "eventos"), "evento").map((e) => texto(e, "descripcion") ?? "").filter(Boolean),
  };
}

export async function ultimoNroOrdenCg(cuitRep: string, ptoEmision: number, amb: Ambiente = ambienteArca()) {
  const r = await llamar(cuitRep, "cgConsultarUltimoNroOrden", "cgConsultarUltimoNroOrdenReq", tag("ptoEmision", ptoEmision), amb);
  return num(texto(r, "nroOrden")) ?? 0;
}

export async function autorizarCertificado(cuitRep: string, s: SolicitudCertificado, nroOrden: number, amb: Ambiente = ambienteArca()) {
  const c = leerCertificacion(await llamar(cuitRep, "cgAutorizar", "cgAutorizarReq", xmlCertificado(s, nroOrden), amb));
  if (!c) throw new Error("ARCA no devolvió el COE del certificado");
  return c;
}

/** Por número de orden (para saber si salió cuando se cortó la comunicación); null si ARCA no lo tiene. */
export async function consultarCertificadoPorOrden(cuitRep: string, ptoEmision: number, nroOrden: number, amb: Ambiente = ambienteArca()) {
  try {
    return leerCertificacion(await llamar(cuitRep, "cgConsultarXNroOrden", "CgConsultarXNroOrdenReq", `${tag("ptoEmision", ptoEmision)}${tag("nroOrden", nroOrden)}`, amb));
  } catch (e) {
    if (e instanceof ErrorArca) return null;
    throw e;
  }
}

export async function consultarCertificado(cuitRep: string, coe: string, pdf: boolean, amb: Ambiente = ambienteArca()) {
  const c = leerCertificacion(await llamar(cuitRep, "cgConsultarXCoe", "cgConsultarXCoeReq", `${tag("coe", soloDigitos(coe))}${pdf ? tag("pdf", "S") : ""}`, amb));
  if (!c) throw new ErrorArca([], `ARCA no encontró el certificado COE ${coe}`);
  return c;
}

export async function informarCalidad(cuitRep: string, coe: string, c: CalidadCg, amb: Ambiente = ambienteArca()) {
  return leerCertificacion(await llamar(cuitRep, "cgInformarCalidad", "CgInformarCalidadReq", `${tag("coe", soloDigitos(coe))}${xmlCalidad(c)}`, amb));
}

/** Anulación en dos pasos (solicitar y confirmar): devuelve el estado que informa ARCA. */
export async function anularCertificado(cuitRep: string, coe: string, paso: "solicitar" | "confirmar", amb: Ambiente = ambienteArca()) {
  const [m, req] = paso === "solicitar" ? ["cgSolicitarAnulacion", "cgSolicitarAnulacionReq"] : ["cgConfirmarAnulacion", "cgConfirmarAnulacionReq"];
  const r = await llamar(cuitRep, m, req, tag("coe", soloDigitos(coe)), amb);
  return texto(r, "estadoCertificado") ?? "";
}
