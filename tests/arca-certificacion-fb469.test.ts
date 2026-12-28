// FB-469: certificación electrónica de granos (WSLPG): depósito, retiro, transferencia, preexistente, calidad y anulación (con ARCA simulado).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { limpiar, adminId } from "./helpers";
import { archivos, generarPedido, guardarCertificado } from "@/lib/arca/config";
import { rutaDisco } from "@/lib/archivosServidor";
import { openssl } from "./helpers";
import { transporte, enviarSoapHttps } from "@/lib/arca/soap";
import { xmlCertificado } from "@/lib/arca/wslpg";
import { anularCertificadoGrano, ctgsParaCertificar, emitirCertificado, informarCalidadCertificado, leerSolicitudCertificado, revisarCertificado } from "@/lib/arca/certificacion";

function conDv(base: string) {
  const p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const v = 11 - (p.reduce((a, x, i) => a + x * Number(base[i]), 0) % 11);
  return base + String(v === 11 ? 0 : v === 10 ? 9 : v);
}
const CF = conDv("3071234567"), PRODUCTOR = conDv("2030303030"), OTRO = conDv("3050000000");
const soap = (c: string) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const ticket = () => soap(`<loginCmsResponse><loginCmsReturn>${esc(`<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`)}</loginCmsReturn></loginCmsResponse>`);
const aut = (nro = 6, coe = "330100000123", estado = "AC") => `<autorizacion><ptoEmision>1</ptoEmision><nroOrden>${nro}</nroOrden><coe>${coe}</coe><estado>${estado}</estado><fechaCertificacion>2026-12-23</fechaCertificacion><pesosResumen><pesoNetoCertificado>29500.00</pesoNetoCertificado></pesosResumen></autorizacion>`;

// El formulario del certificado de depósito, como lo manda la pantalla
const formP = (x: Record<string, string> = {}) => ({
  tipo: "P", cuitDepositante: PRODUCTOR, codGrano: "23", campania: "2526", descripcionGrano: "Soja",
  ctg_0_incluir: "1", ctg_0_ctg: "10200000042", ctg_0_cp: "1-42", ctg_0_peso: "30000", ctg_0_humedad: "14,5", ctg_0_mermaSecado: "500", ctg_0_impSecado: "12000,50", ctg_0_tarSecado: "400",
  ctg_1_incluir: "", ctg_1_ctg: "10200000099", ctg_1_peso: "28000",
  montoSecado: "12000,50", secadoDe: "14,5", secadoA: "13,5", ...x,
});

describe("FB-469: certificación electrónica de granos", () => {
  let dir = "", u = 0, rs = 0;
  const pedidos: { url: string; accion: string; cuerpo: string }[] = [];
  let respuestas: Record<string, () => string> = {};
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "cg-")); process.env.ARCA_DIR = dir; process.env.ARCA_AMBIENTE = "homologacion"; });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.ARCA_DIR; delete process.env.ARCA_AMBIENTE; transporte.enviar = enviarSoapHttps; });
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    await prisma.certificadoGrano.deleteMany();
    await prisma.razonSocial.deleteMany({ where: { nombre: "Prueba CG SRL" } });
    rs = (await prisma.razonSocial.create({ data: { nombre: "Prueba CG SRL", cuit: CF, iibbCg: "901-123456-7", actividadCg: 29, ptoEmisionCg: 1 } })).id;
    await generarPedido(CF, "Campo Fértil SRL");
    await guardarCertificado(CF, (await openssl(["req", "-x509", "-key", rutaDisco(archivos(CF).clave), "-subj", `/CN=erp${CF}`, "-days", "30"])).toString());
    pedidos.length = 0;
    respuestas = { cgConsultarUltimoNroOrden: () => `<nroOrden>5</nroOrden>`, cgAutorizar: () => aut() };
    transporte.enviar = async (url, accion, cuerpo) => {
      if (url.includes("wsaa")) return ticket();
      const m = accion.split("/").pop()!;
      pedidos.push({ url, accion: m, cuerpo });
      const r = respuestas[m];
      if (!r) throw new Error(`sin respuesta simulada para ${m}`);
      return soap(`<${m}Resp><oReturn>${r()}</oReturn></${m}Resp>`);
    };
  });

  it("arma cada tipo de certificado en el orden del WSDL", () => {
    const d = { cuit: CF, ptoEmision: 1, iibb: "9011234567", actividad: 29 };
    const p = leerSolicitudCertificado(formP({ cuitCorredor: OTRO }), d);
    if (!p.ok) throw new Error(p.error);
    expect(p.kg).toBe(29500);
    const x = xmlCertificado(p.s, 6);
    const orden = ["<cabecera><tipoCertificado>P", "<ptoEmision>1", "<nroOrden>6", "<nroIngBrutoDepositario>9011234567", "<titularGrano>T", `<cuitDepositante>${PRODUCTOR}`, "<codGrano>23", "<campania>2526", `<cuitCorredor>${OTRO}`, "</cabecera><primaria><nroActDepositario>29",
      "<ctg><nroCTG>10200000042", "<nroCartaDePorte>1-42", "<pesoNetoConfirmadoDefinitivo>30000.00", "<porcentajeSecadoHumedad>14.50", "<importeSecado>12000.50", "<pesoNetoMermaSecado>500.00", "<tarifaSecado>400.00", "<importeZarandeo>0.00", "</ctg><descripcionTipoGrano>SOJA",
      "<montoAlmacenaje>0.00", "<porcentajeSecadoDe>14.50", "<porcentajeSecadoA>13.50", "<montoSecado>12000.50", "<montoOtros>", "<pesoNetoMermaVolatil>0.00</pesoNetoMermaVolatil></primaria>"];
    let pos = -1;
    for (const o of orden) { const q = x.indexOf(o, pos + 1); expect(q, o).toBeGreaterThan(pos); pos = q; }
    expect(x).not.toContain("10200000099"); // la que no se marcó
    // Retiro y transferencia
    expect(leerSolicitudCertificado({ tipo: "T", cuitDepositante: PRODUCTOR, codGrano: "23", campania: "2526", coeDeposito: "330100000123", kilos: "10000" }, d)).toMatchObject({ ok: false, error: /quien recibe/ });
    expect(leerSolicitudCertificado({ tipo: "R", cuitDepositante: PRODUCTOR, codGrano: "23", campania: "2526", coeDeposito: "330100000123", kilos: "10000", kilosDisponibles: "8000" }, d)).toMatchObject({ ok: false, error: /8\.000 kg disponibles/ });
    const t = leerSolicitudCertificado({ tipo: "T", cuitDepositante: PRODUCTOR, codGrano: "23", campania: "2526", coeDeposito: "330100000123", kilos: "10.000", cuitReceptor: OTRO }, d);
    if (!t.ok) throw new Error(t.error);
    expect(xmlCertificado(t.s, 7)).toContain(`<retiroTransferencia><certificadoDeposito><coeCertificadoDeposito>330100000123</coeCertificadoDeposito><pesoNeto>10000</pesoNeto></certificadoDeposito><nroActDepositario>29</nroActDepositario><cuitReceptor>${OTRO}</cuitReceptor></retiroTransferencia>`);
    // Preexistente
    const e = leerSolicitudCertificado({ tipo: "E", cuitDepositante: CF, codGrano: "23", campania: "2526", nroPlanta: "3091", tipoPreexistente: "1", nroPreexistente: "530305327", cacPreexistente: "85113524869336", fechaPreexistente: "2026-11-26", kilos: "10000" }, d);
    if (!e.ok) throw new Error(e.error);
    expect(xmlCertificado(e.s, 8)).toContain("<titularGrano>P</titularGrano>");
    expect(xmlCertificado(e.s, 8)).toContain("<preexistente><nroPlanta>3091</nroPlanta><tipoCertificadoDepositoPreexistente>1</tipoCertificadoDepositoPreexistente><nroCertificadoDepositoPreexistente>530305327</nroCertificadoDepositoPreexistente><cacCertificadoDepositoPreexistente>85113524869336</cacCertificadoDepositoPreexistente><fechaEmisionCertificadoDepositoPreexistente>2026-11-26</fechaEmisionCertificadoDepositoPreexistente><pesoNeto>10000.000</pesoNeto></preexistente>");
    // Calidad
    expect(leerSolicitudCertificado(formP({ cal_analisis: "10", cal_boletin: "11", cal_grado: "F1" }), d)).toMatchObject({ ok: false, error: /valor de grado/ });
    expect(leerSolicitudCertificado(formP({ ctg_0_incluir: "" }), d)).toMatchObject({ ok: false, error: /al menos una/ });
  });

  it("FB-475: la calidad lleva los rubros del análisis (como el certificado de ejemplo: G2, proteína 11, factor 100)", () => {
    const d = { cuit: CF, ptoEmision: 1, iibb: "9011234567", actividad: 29 };
    const l = leerSolicitudCertificado(formP({ cal_analisis: "100000197", cal_boletin: "100000197", cal_grado: "G2", cal_proteina: "11", cal_factor: "100",
      cal_rubro_0_desc: "Peso Hectolitrico", cal_rubro_0_pct: "76", cal_rubro_0_tipo: "B", cal_rubro_0_valor: "0", cal_rubro_1_desc: "Proteinas", cal_rubro_1_pct: "11", cal_rubro_2_desc: "" }), d);
    if (!l.ok) throw new Error(l.error);
    expect(xmlCertificado(l.s, 6)).toContain("<calidad><analisisMuestra>100000197</analisisMuestra><nroBoletin>100000197</nroBoletin><codGrado>G2</codGrado><valorContProteico>11.00</valorContProteico><valorFactor>100</valorFactor><detalleMuestraAnalisis><descripcionRubro>Peso Hectolitrico</descripcionRubro><tipoRubro>B</tipoRubro><porcentaje>76.00</porcentaje><valor>0.00</valor></detalleMuestraAnalisis><detalleMuestraAnalisis><descripcionRubro>Proteinas</descripcionRubro><tipoRubro>B</tipoRubro><porcentaje>11.00</porcentaje><valor>0.00</valor></detalleMuestraAnalisis></calidad>");
    expect(leerSolicitudCertificado(formP({ cal_analisis: "1", cal_boletin: "1", cal_grado: "G2", cal_rubro_0_desc: "Peso Hectolitrico" }), d)).toMatchObject({ ok: false, error: /Peso Hectolitrico/ });
    // números con punto decimal o con coma; el punto de miles sigue funcionando
    const n = leerSolicitudCertificado(formP({ ctg_0_peso: "30.000", ctg_0_humedad: "14.5", ctg_0_mermaSecado: "500" }), d);
    if (!n.ok) throw new Error(n.error);
    expect(n.s.primaria!.ctgs[0]).toMatchObject({ pesoNeto: 30000, humedad: 14.5 });
  });

  it("emite el certificado de depósito con el número siguiente y no certifica dos veces la misma carta de porte", async () => {
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toEqual({ ok: true, id: expect.any(Number), coe: "330100000123" });
    const a = pedidos.find((p) => p.accion === "cgAutorizar")!;
    expect(a.url).toContain("wslpg");
    expect(a.cuerpo).toContain(`<ns:cgAutorizarReq><auth><token>T</token><sign>S</sign><cuit>${CF}</cuit></auth><cabecera><tipoCertificado>P</tipoCertificado><ptoEmision>1</ptoEmision><nroOrden>6</nroOrden>`);
    expect(await prisma.certificadoGrano.findFirstOrThrow()).toMatchObject({ tipo: "P", coe: "330100000123", estado: "AC", kg: 29500, nroOrden: 6, cuitDepositante: PRODUCTOR });
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toMatchObject({ ok: false, error: /ya está en el certificado COE 330100000123/ });
    // sin los datos de certificación de la razón social no se puede
    await prisma.razonSocial.update({ where: { id: rs }, data: { iibbCg: null } });
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toMatchObject({ ok: false, error: /ingresos brutos/ });
  });

  it("FB-470: revisar sin emitir hace los controles y no manda nada a ARCA", async () => {
    const r = await revisarCertificado({ ...formP(), razonSocialId: String(rs) });
    if (!r.ok) throw new Error(r.error);
    expect(r.resumen.join("\n")).toMatch(/CTG 10200000042: 30\.000 kg − merma secado 500 kg \(humedad 14,5 %\)/);
    expect(r.resumen.at(-1)).toBe("Kilos a certificar: 29.500 kg");
    expect(await revisarCertificado({ ...formP({ ctg_0_peso: "x" }), razonSocialId: String(rs) })).toMatchObject({ ok: false });
    expect(pedidos).toEqual([]);
    expect(await prisma.certificadoGrano.count()).toBe(0);
  });

  it("si ARCA lo rechaza queda como no emitido; si se corta, se averigua si salió", async () => {
    respuestas.cgAutorizar = () => `<errores><error><codigo>3001</codigo><descripcion>La CTG no está confirmada</descripcion></error></errores>`;
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toMatchObject({ ok: false, error: /La CTG no está confirmada \(código 3001\)/ });
    expect((await prisma.certificadoGrano.findFirstOrThrow()).estado).toBe("ERROR");
    // el número que ARCA rechazó se vuelve a usar (no queda repetido)
    respuestas.cgAutorizar = () => aut(6, "330100000111");
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toMatchObject({ ok: true, coe: "330100000111" });
    expect(await prisma.certificadoGrano.findMany()).toMatchObject([{ nroOrden: 6, estado: "AC", error: null }]);
    await prisma.certificadoGrano.deleteMany();
    respuestas.cgConsultarUltimoNroOrden = () => `<nroOrden>6</nroOrden>`;
    respuestas.cgAutorizar = () => { throw new Error("socket hang up"); };
    respuestas.cgConsultarXNroOrden = () => aut(7, "330100000124");
    expect(await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u)).toMatchObject({ ok: true, coe: "330100000124" });
  });

  it("emite una transferencia y un retiro, informa la calidad y anula en dos pasos", async () => {
    const r = await emitirCertificado({ tipo: "T", razonSocialId: String(rs), cuitDepositante: PRODUCTOR, codGrano: "23", campania: "2526", coeDeposito: "330100000123", kilos: "10000", cuitReceptor: OTRO }, u);
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.certificadoGrano.findFirstOrThrow({ where: { tipo: "T" } })).toMatchObject({ coeOrigen: "330100000123", kg: 29500 });
    // calidad: solo en un certificado de depósito
    const t = await prisma.certificadoGrano.findFirstOrThrow({ where: { tipo: "T" } });
    expect(await informarCalidadCertificado(t.id, { cal_analisis: "1", cal_boletin: "2", cal_grado: "G1" }, u)).toMatchObject({ ok: false });
    await prisma.certificadoGrano.deleteMany();
    respuestas.cgAutorizar = () => aut(6, "330100000200");
    await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u);
    const p = await prisma.certificadoGrano.findFirstOrThrow();
    respuestas.cgInformarCalidad = () => aut(6, "330100000200");
    expect(await informarCalidadCertificado(p.id, { cal_analisis: "1", cal_boletin: "2", cal_grado: "G2", cal_proteina: "38,5" }, u)).toEqual({ ok: true });
    expect(pedidos.at(-1)!.cuerpo).toContain("<coe>330100000200</coe><calidad><analisisMuestra>1</analisisMuestra><nroBoletin>2</nroBoletin><codGrado>G2</codGrado><valorContProteico>38.50</valorContProteico></calidad>");
    expect((await prisma.certificadoGrano.findUniqueOrThrow({ where: { id: p.id } })).calidadEn).not.toBeNull();
    respuestas.cgSolicitarAnulacion = () => `<estadoCertificado>PA</estadoCertificado>`;
    expect(await anularCertificadoGrano(p.id, "solicitar", u)).toEqual({ ok: true, estado: "PA" });
    respuestas.cgConfirmarAnulacion = () => `<estadoCertificado>AN</estadoCertificado>`;
    expect(await anularCertificadoGrano(p.id, "confirmar", u)).toEqual({ ok: true, estado: "AN" });
    expect(await anularCertificadoGrano(p.id, "confirmar", u)).toMatchObject({ ok: false });
  });

  it("trae las cartas de porte para certificar con su ingreso y si ya están certificadas; sin datos, lista vacía", async () => {
    const prod = await prisma.cliente.create({ data: { razonSocial: "Productor", cuit: PRODUCTOR } });
    const soja = await prisma.productoCarga.findFirstOrThrow({ where: { nombre: "Soja" } });
    const ing = await prisma.ingresoPlanta.create({ data: { fecha: new Date("2026-12-23"), productoId: soja.id, productorId: prod.id, operacion: "ACOPIO", kgSinMerma: 29500, kgConMerma: 30000, mermaKg: 500, humedad: 14.5, ctg: "10200000042" } });
    respuestas.cgBuscarCtg = () => `<ctg><campania>2526</campania><nroPlanta>3091</nroPlanta><nroCtg>10200000042</nroCtg><tipoCtg>CPE</tipoCtg><nroCartaPorte>1-42</nroCartaPorte><kilosConfirmados>30000</kilosConfirmados><fechaConfirmacionCtg>2026-12-22</fechaConfirmacionCtg><codGrano>23</codGrano></ctg><ctg><nroCtg>10200000099</nroCtg><kilosConfirmados>28000</kilosConfirmados></ctg>`;
    await emitirCertificado({ ...formP(), razonSocialId: String(rs) }, u);
    const l = await ctgsParaCertificar(CF, { cuitDepositante: PRODUCTOR, codGrano: 23, campania: 2526 });
    expect(l.map((c) => [c.ctg, c.kilos, c.ingreso?.id ?? null, c.ingreso?.mermaKg ?? null, c.certificado])).toEqual([["10200000042", 30000, ing.id, 500, "330100000123"], ["10200000099", 28000, null, null, null]]);
    expect(pedidos.find((p) => p.accion === "cgBuscarCtg")!.cuerpo).toContain(`<tipoCertificado>P</tipoCertificado><cuitDepositante>${PRODUCTOR}</cuitDepositante><codGrano>23</codGrano><campania>2526</campania>`);
    respuestas.cgBuscarCtg = () => `<errores><error><codigo>600</codigo><descripcion>No existen datos</descripcion></error></errores>`;
    expect(await ctgsParaCertificar(CF, { cuitDepositante: PRODUCTOR, codGrano: 23, campania: 2526 })).toEqual([]);
  });
});
