import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { limpiar } from "./helpers";
import { execFile } from "node:child_process";
import { URLS, archivos, cuitValido, estadoCertificado, generarPedido, guardarCertificado } from "@/lib/arca/config";
import { rutaDisco } from "@/lib/archivosServidor";

/** El programa openssl solo se usa en las pruebas, para verificar lo que arma el ERP (FB-453). */
function openssl(args: string[], entrada?: string | Buffer): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const p = execFile("openssl", args, { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 }, (e, out, err) => (e ? mal(new Error(`openssl: ${String(err || e.message).trim()}`)) : ok(out)));
    if (entrada !== undefined) p.stdin?.end(entrada); else p.stdin?.end();
  });
}
import { transporte, enviarSoapHttps, respuestaSoap, resumenRespuesta } from "@/lib/arca/soap";
import { leerXml, texto } from "@/lib/arca/xml";
import { traerCartaPorte } from "@/lib/arca/cartaPorte";
import { obtenerTicket } from "@/lib/arca/wsaa";

// CUIT de prueba con dígito verificador válido
function conDv(base: string) {
  const p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const v = 11 - (p.reduce((a, x, i) => a + x * Number(base[i]), 0) % 11);
  return base + String(v === 11 ? 0 : v === 10 ? 9 : v);
}
const CUIT_CF = conDv("3071234567"), CUIT_PROD = conDv("2023456789"), CUIT_COMPRADOR = conDv("3050000000"), CUIT_FLETE = conDv("2030303030"), CUIL_CHOFER = conDv("2028123456");

const ticketXml = (vence: string) => `<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${vence}</expirationTime></header><credentials><token>TOKEN123</token><sign>SIGN456</sign></credentials></loginTicketResponse>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const soap = (cuerpo: string) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`;
const cpeXml = `<ns2:ConsultarCPEAutomotorResp xmlns:ns2="https://serviciosjava.afip.gob.ar/wscpe/"><respuesta>
  <cabecera><tipoCartaPorte>74</tipoCartaPorte><sucursal>1</sucursal><nroOrden>345</nroOrden><nroCTG>10100012345</nroCTG><fechaEmision>2026-11-20T08:00:00-03:00</fechaEmision><estado>CN</estado></cabecera>
  <origen><cuit>${CUIT_PROD}</cuit><codProvincia>12</codProvincia><codLocalidad>5544</codLocalidad></origen>
  <correspondeRetiroProductor>false</correspondeRetiroProductor>
  <intervinientes><cuitRemitenteComercialVentaPrimaria>${CUIT_CF}</cuitRemitenteComercialVentaPrimaria></intervinientes>
  <datosCarga><codGrano>23</codGrano><pesoBruto>45000</pesoBruto><pesoTara>15000</pesoTara><cosecha>2526</cosecha><pesoBrutoDescarga>44800</pesoBrutoDescarga><pesoTaraDescarga>15020</pesoTaraDescarga></datosCarga>
  <destino><cuit>${CUIT_COMPRADOR}</cuit><planta>1234</planta><domicilioDestino>Puerto San Martín</domicilioDestino></destino>
  <destinatario><cuit>${CUIT_COMPRADOR}</cuit></destinatario>
  <transporte><cuitTransportista>${CUIT_FLETE}</cuitTransportista><dominio>ab123cd</dominio><dominio>AA111BB</dominio><fechaHoraPartida>2026-11-20T09:30:00-03:00</fechaHoraPartida><kmRecorrer>320</kmRecorrer><cuitChofer>${CUIL_CHOFER}</cuitChofer></transporte>
  <pdf>JVBERi0=</pdf></respuesta></ns2:ConsultarCPEAutomotorResp>`;

describe("FB-285: conexión con ARCA para traer la carta de porte por CTG", () => {
  let dir = "";
  const pedidos: { url: string; accion: string; cuerpo: string }[] = [];
  let respuestaCpe = cpeXml;
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "arca-")); process.env.ARCA_DIR = dir; process.env.ARCA_AMBIENTE = "homologacion"; });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.ARCA_DIR; delete process.env.ARCA_AMBIENTE; transporte.enviar = enviarSoapHttps; });
  beforeEach(async () => {
    await limpiar();
    await prisma.razonSocial.deleteMany({ where: { nombre: "Prueba ARCA SRL" } });
    pedidos.length = 0; respuestaCpe = cpeXml;
    rmSync(dir, { recursive: true, force: true });
    transporte.enviar = async (url, accion, cuerpo) => {
      pedidos.push({ url, accion, cuerpo });
      if (url.includes("wsaa")) return soap(`<loginCmsResponse><loginCmsReturn>${esc(ticketXml(new Date(Date.now() + 12 * 3600000).toISOString()))}</loginCmsReturn></loginCmsResponse>`);
      if (accion.endsWith("consultarTiposGrano")) return soap(`<r><respuesta><grano><codigo>23</codigo><descripcion>SOJA</descripcion></grano><grano><codigo>19</codigo><descripcion>MAIZ</descripcion></grano></respuesta></r>`);
      return soap(respuestaCpe);
    };
  });

  async function conectar(cuit = CUIT_CF) {
    await prisma.razonSocial.create({ data: { nombre: "Prueba ARCA SRL", cuit: `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}` } });
    const csr = await generarPedido(cuit, "Campo Fértil SRL");
    expect(csr).toContain("BEGIN CERTIFICATE REQUEST");
    // Simula el certificado que devuelve ARCA: firmado con la misma clave
    const a = archivos(cuit);
    expect((await openssl(["req", "-verify", "-noout"], csr)).toString() + "ok").toContain("ok");
    const crt = (await openssl(["req", "-x509", "-key", rutaDisco(a.clave), "-subj", `/CN=erp${cuit}/serialNumber=CUIT ${cuit}`, "-days", "30"])).toString();
    await guardarCertificado(cuit, crt);
  }

  it("valida el CUIT y arma clave, pedido y certificado; rechaza un certificado de otra clave", async () => {
    expect(cuitValido(CUIT_CF)).toBe(true);
    await expect(generarPedido("123", "X")).rejects.toThrow(/CUIT/);
    await conectar();
    const e = await estadoCertificado(CUIT_CF);
    expect(e).toMatchObject({ tieneClave: true, tienePedido: true });
    expect(e.certificado?.coincide).toBe(true);
    const otra = (await openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "/dev/null", "-subj", "/CN=otro", "-days", "1"])).toString();
    await expect(guardarCertificado(CUIT_CF, otra)).rejects.toThrow(/no corresponde/);
    await expect(guardarCertificado(CUIT_CF, "hola")).rejects.toThrow(/no es un certificado/);
  });

  it("pide el acceso una sola vez (lo reusa) con el pedido firmado", async () => {
    await conectar();
    const t = await obtenerTicket(CUIT_CF);
    expect(t).toMatchObject({ token: "TOKEN123", sign: "SIGN456" });
    await obtenerTicket(CUIT_CF);
    expect(pedidos.filter((p) => p.url.includes("wsaa"))).toHaveLength(1);
    const cms = /<ns:in0>([^<]+)<\/ns:in0>/.exec(pedidos[0].cuerpo)![1];
    const firmado = (await openssl(["cms", "-verify", "-noverify", "-inform", "DER"], Buffer.from(cms, "base64"))).toString();
    expect(firmado).toContain("<service>wscpe</service>");
    expect(pedidos[0].url).toContain("wsaahomo");
  });

  it("trae la carta de porte y completa el egreso con lo que reconoce (titular, comprador, kilos, transporte)", async () => {
    await conectar();
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", cuit: CUIT_CF, interno: true } });
    const prod = await prisma.cliente.create({ data: { razonSocial: "Productor Pérez", cuit: `${CUIT_PROD.slice(0, 2)}-${CUIT_PROD.slice(2, 10)}-${CUIT_PROD.slice(10)}` } });
    const comp = await prisma.cliente.create({ data: { razonSocial: "Cargill SA", cuit: CUIT_COMPRADOR } });
    await prisma.proveedor.create({ data: { razonSocial: "Fletes Sur", cuit: CUIT_FLETE } });
    await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", cuil: CUIL_CHOFER } });
    const soja = await prisma.productoCarga.findFirstOrThrow({ where: { nombre: "Soja" } });
    const r = await traerCartaPorte("10100012345", "egreso");
    if (!r.ok) throw new Error(r.error);
    expect(r.valores).toMatchObject({
      ctg: "10100012345", fecha: "2026-11-20", productoId: String(soja.id), titularId: String(prod.id), compradorId: String(comp.id),
      kgDeclarados: "30000", kgDescargados: "29780", transporte: "Fletes Sur", chofer: "Gómez, Raúl", patente: "AB123CD / AA111BB",
      km: "320", remitenteComercial: "Campo Fértil SRL", cartaPorte: "1-345",
    });
    expect(r.cpe.estadoNombre).toBe("Confirmada (descargada)");
    expect(r.avisos).toEqual([]);
    expect(r.resumen.find(([k]) => k === "Kg descargados en destino")?.[1]).toContain("29.780 kg");
    // FB-429: todo lo que devolvió ARCA, campo por campo
    expect(r.cpe.todo).toContainEqual(["Cabecera › CTG", "10100012345"]);
    expect(r.cpe.todo.some(([k]) => k === "Carga › Peso bruto (descarga)")).toBe(true);
    void cf;
    // El pedido a ARCA lleva el CTG y el CUIT representado
    const p = pedidos.find((x) => x.accion.endsWith("consultarCPEAutomotor"))!;
    const x = leerXml(p.cuerpo);
    expect(texto(x, "nroCTG")).toBe("10100012345");
    expect(texto(x, "cuitRepresentada")).toBe(CUIT_CF);
    expect(texto(x, "token")).toBe("TOKEN123");
  });

  it("ingreso directo: completa productor, kilos de origen, fecha de carta de porte; avisa lo que no reconoce", async () => {
    await conectar();
    const r = await traerCartaPorte("10100012345", "ingreso");
    if (!r.ok) throw new Error(r.error);
    expect(r.valores).toMatchObject({ fechaCartaPorte: "2026-11-20", kgDeclarado: "30000", patente: "AB123CD / AA111BB", transporte: `CUIT ${CUIT_FLETE}` });
    expect(r.valores.productorId).toBeUndefined();
    expect(r.avisos.join(" ")).toMatch(/titular .*no está cargado como cliente/);
  });

  it("errores: sin razón social conectada, CTG incompleto y error que devuelve ARCA", async () => {
    expect((await traerCartaPorte("10100012345", "egreso")).ok).toBe(false);
    await conectar();
    expect(await traerCartaPorte("123", "egreso")).toMatchObject({ ok: false, error: expect.stringMatching(/completo/) });
    respuestaCpe = `<r><respuesta><errores><error><codigo>2005</codigo><descripcion>No existe la carta de porte o no tiene permisos</descripcion></error></errores></respuesta></r>`;
    expect(await traerCartaPorte("10100099999", "egreso")).toMatchObject({ ok: false, error: expect.stringMatching(/No existe.*2005/) });
  });

  it("FB-398: una respuesta que no es SOAP dice qué devolvió ARCA", () => {
    expect(() => respuestaSoap("<html><head><title>Servicio no disponible</title></head><body><h1>Error 503</h1><p>Intente más tarde</p></body></html>")).toThrow(/respuesta inesperada: Servicio no disponible.*Error 503 Intente más tarde/);
    expect(() => respuestaSoap("")).toThrow(/respuesta inesperada: \(vacía\)/);
    expect(resumenRespuesta("x".repeat(500)).length).toBe(200);
    // La carta de porte está en cpea-ws (la dirección vieja de serviciosjava da 404)
    expect([URLS.produccion.wscpe, URLS.homologacion.wscpe]).toEqual(["https://cpea-ws.afip.gob.ar/wscpe/services/soap", "https://cpea-ws-qaext.afip.gob.ar/wscpe/services/soap"]);
  });

  it("no guarda el certificado ni la clave dentro del repositorio", () => {
    expect(rutaDisco(archivos(CUIT_CF).clave).startsWith(dir)).toBe(true);
    expect(readFileSync(".gitignore", "utf8")).toMatch(/storage/);
  });
});
