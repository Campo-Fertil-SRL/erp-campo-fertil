// FB-465: emitir, anular y confirmar cartas de porte automotor en ARCA desde el ERP (con ARCA simulado).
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
import { xmlSolicitud, type SolicitudCpe } from "@/lib/arca/wscpeEmision";
import { anularCartaPorte, revisarCartaPorte, cartasRecibidas, sucursalesUsadas, confirmarArriboCtg, confirmarArriboIngreso, confirmarDefinitivaIngreso, emitirCartaPorte, leerSolicitud } from "@/lib/arca/emitirCpe";

function conDv(base: string) {
  const p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const v = 11 - (p.reduce((a, x, i) => a + x * Number(base[i]), 0) % 11);
  return base + String(v === 11 ? 0 : v === 10 ? 9 : v);
}
const CF = conDv("3071234567"), COMPRADOR = conDv("3050000000"), FLETE = conDv("2030303030"), CHOFER = conDv("2028123456");
const soap = (c: string) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const ticket = () => soap(`<loginCmsResponse><loginCmsReturn>${esc(`<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`)}</loginCmsReturn></loginCmsResponse>`);
const cpe = (estado: string, extra = "") => `<respuesta><cabecera><tipoCartaPorte>74</tipoCartaPorte><sucursal>1</sucursal><nroOrden>42</nroOrden><nroCTG>10200000042</nroCTG><estado>${estado}</estado></cabecera><destino><cuit>${CF}</cuit></destino><destinatario><cuit>${CF}</cuit></destinatario>${extra}</respuesta>`;

// Un formulario completo, como lo manda la pantalla
const form = (x: Record<string, string> = {}) => ({
  origenTipo: "PLANTA", origenProvincia: "12", origenLocalidad: "5544", origenPlanta: "1234", codGrano: "23", cosecha: "2526", pesoBruto: "45000", pesoTara: "15000",
  destinoCuit: COMPRADOR, destinoProvincia: "12", destinoLocalidad: "777", destinoPlanta: "9876", destinatarioCuit: COMPRADOR,
  cuitTransportista: FLETE, dominio1: "ab123cd", dominio2: "AA111BB", fechaPartida: "2026-12-23T09:30", km: "320", cuitChofer: CHOFER, cuitPagadorFlete: CF, noFumigada: "1",
  itv__cuitRemitenteComercialVentaPrimaria: CF, observaciones: "Prueba & <otra>", ...x,
});

describe("FB-465: carta de porte automotor emitida y confirmada desde el ERP", () => {
  let dir = "", u = 0, rs = 0, egreso = 0;
  const pedidos: { accion: string; cuerpo: string }[] = [];
  let respuestas: Record<string, () => string> = {};
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "cpe-")); process.env.ARCA_DIR = dir; process.env.ARCA_AMBIENTE = "homologacion"; });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.ARCA_DIR; delete process.env.ARCA_AMBIENTE; transporte.enviar = enviarSoapHttps; });
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    await prisma.cartaPorteEmitida.deleteMany();
    await prisma.recepcionCpe.deleteMany();
    await prisma.razonSocial.deleteMany({ where: { nombre: "Prueba CPE SRL" } });
    rs = (await prisma.razonSocial.create({ data: { nombre: "Prueba CPE SRL", cuit: CF } })).id;
    await generarPedido(CF, "Campo Fértil SRL");
    await guardarCertificado(CF, (await openssl(["req", "-x509", "-key", rutaDisco(archivos(CF).clave), "-subj", `/CN=erp${CF}`, "-days", "30"])).toString());
    const titular = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", cuit: CF, interno: true } });
    const soja = await prisma.productoCarga.findFirstOrThrow({ where: { nombre: "Soja" } });
    egreso = (await prisma.egresoPlanta.create({ data: { fecha: new Date("2026-12-23"), productoId: soja.id, titularId: titular.id, kgNetos: 30000 } })).id;
    pedidos.length = 0;
    respuestas = { consultarUltNroOrden: () => `<respuesta><nroOrden>41</nroOrden></respuesta>`, autorizarCPEAutomotor: () => cpe("AC", "<pdf>JVBERi0=</pdf>") };
    transporte.enviar = async (url, accion, cuerpo) => {
      if (url.includes("wsaa")) return ticket();
      const m = accion.split("/").pop()!;
      pedidos.push({ accion: m, cuerpo });
      const r = respuestas[m];
      if (!r) throw new Error(`sin respuesta simulada para ${m}`);
      return soap(`<x>${r()}</x>`);
    };
  });

  it("arma el pedido en el orden del manual y revisa lo cargado", () => {
    const l = leerSolicitud(form(), CF);
    if (!l.ok) throw new Error(l.error);
    const x = xmlSolicitud(l.s as SolicitudCpe, 1, 42);
    const orden = ["<cabecera>", "<tipoCP>74", "<sucursal>1", "<nroOrden>42", "<origen><operador>", "<planta>1234", "<correspondeRetiroProductor>false", "<esSolicitanteCampo>false", "<intervinientes><cuitRemitenteComercialVentaPrimaria>", "<datosCarga><codGrano>23", "<cosecha>2526", "<pesoBruto>45000", "<pesoTara>15000", "<destino><cuit>", "<esDestinoCampo>false", "<planta>9876", "<destinatario>", "<transporte><cuitTransportista>", "<dominio>AB123CD", "<dominio>AA111BB", "<fechaHoraPartida>2026-12-23T09:30:00", "<kmRecorrer>320", "<cuitChofer>", "<cuitPagadorFlete>", "<mercaderiaFumigada>true", "<observaciones>Prueba &amp; &lt;otra&gt;"];
    let pos = -1;
    for (const o of orden) { const p = x.indexOf(o, pos + 1); expect(p, o).toBeGreaterThan(pos); pos = p; }
    // Desde el campo: «productor» y el solicitante es campo
    const c = leerSolicitud(form({ origenTipo: "CAMPO", origenPlanta: "" }), CF);
    if (!c.ok) throw new Error(c.error);
    expect(xmlSolicitud(c.s, 1, 1)).toContain("<productor><codProvincia>12</codProvincia><codLocalidad>5544</codLocalidad></productor></origen><correspondeRetiroProductor>false</correspondeRetiroProductor><esSolicitanteCampo>true</esSolicitanteCampo>");
    expect(leerSolicitud(form({ dominio1: "XX1" }), CF)).toMatchObject({ ok: false, error: /patente/ });
    expect(leerSolicitud(form({ pesoTara: "50000" }), CF)).toMatchObject({ ok: false, error: /bruto/ });
    expect(leerSolicitud(form({ origenPlanta: "" }), CF)).toMatchObject({ ok: false, error: /planta de origen/ });
    expect(leerSolicitud(form({ cuitChofer: "20111111111" }), CF)).toMatchObject({ ok: false, error: /chofer/ });
    expect(leerSolicitud(form({ cosecha: "25" }), CF)).toMatchObject({ ok: false, error: /cosecha/ });
  });

  it("emite desde el egreso con el número de orden siguiente y le deja el CTG; no emite otra para el mismo egreso", async () => {
    const r = await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u);
    expect(r).toMatchObject({ ok: true, ctg: "10200000042" });
    expect(pedidos.map((p) => p.accion)).toEqual(["consultarUltNroOrden", "autorizarCPEAutomotor"]);
    expect(pedidos[1].cuerpo).toContain("<nroOrden>42</nroOrden>");
    expect(await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: egreso } })).toMatchObject({ ctg: "10200000042", cartaPorte: "1-42" });
    expect(await prisma.cartaPorteEmitida.findFirstOrThrow()).toMatchObject({ estado: "AC", nroOrden: 42, origen: "PLANTA", ambiente: "homologacion" });
    expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: false, error: /Ya tiene la carta de porte 1-42/ });
  });

  it("FB-470: revisar sin emitir hace los controles y no manda nada a ARCA", async () => {
    const r = await revisarCartaPorte({ ...form(), razonSocialId: String(rs) });
    if (!r.ok) throw new Error(r.error);
    expect(r.resumen.join("\n")).toMatch(/bruto 45\.000 kg − tara 15\.000 kg = neto 30\.000 kg/);
    expect(r.resumen.join("\n")).toMatch(/patentes AB123CD \/ AA111BB/);
    expect(await revisarCartaPorte({ ...form({ dominio1: "X" }), razonSocialId: String(rs) })).toMatchObject({ ok: false, error: /patente/ });
    expect(pedidos).toEqual([]);
    expect(await prisma.cartaPorteEmitida.count()).toBe(0);
  });

  it("si ARCA la rechaza no se toca el egreso; si se corta, se averigua si salió", async () => {
    respuestas.autorizarCPEAutomotor = () => `<respuesta><errores><error><codigo>1234</codigo><descripcion>La planta de destino no existe</descripcion></error></errores></respuesta>`;
    expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: false, error: /La planta de destino no existe/ });
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: egreso } })).ctg).toBeNull();
    expect((await prisma.cartaPorteEmitida.findFirstOrThrow()).estado).toBe("ERROR");
    // Se corta la comunicación al emitir y la consulta tampoco responde: queda «enviando» (FB-469: reusa el número que ARCA rechazó)
    respuestas.autorizarCPEAutomotor = () => { throw new Error("ARCA no respondió (tiempo agotado)"); };
    respuestas.consultarCPEAutomotor = () => { throw new Error("ARCA no respondió (tiempo agotado)"); };
    expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: false, error: /No se sabe si se emitió/ });
    expect(await prisma.cartaPorteEmitida.findMany()).toMatchObject([{ estado: "ENVIANDO", nroOrden: 42 }]);
    // La próxima vez: ARCA dice que sí la emitió → queda en el egreso y no se emite otra
    respuestas.consultarCPEAutomotor = () => cpe("AC");
    expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: false, error: /Ya tiene la carta de porte 1-42/ });
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: egreso } })).ctg).toBe("10200000042");
  });

  it("anula una carta de porte activa", async () => {
    const r = await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u);
    if (!r.ok) throw new Error(r.error);
    expect(await anularCartaPorte(r.id, "3", "", u)).toMatchObject({ ok: false, error: /Otro/ });
    respuestas.anularCPE = () => `<respuesta><cabecera><estado>AN</estado></cabecera></respuesta>`;
    expect(await anularCartaPorte(r.id, "2", "", u)).toEqual({ ok: true });
    expect(pedidos.at(-1)!.cuerpo).toContain("<anulacionMotivo>2</anulacionMotivo>");
    expect(await prisma.cartaPorteEmitida.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ estado: "AN", motivoAnulacion: "Pérdida de la carga" });
  });

  it("confirma el arribo y la confirmación definitiva de lo que recibe la planta", async () => {
    const prod = await prisma.cliente.create({ data: { razonSocial: "Productor", cuit: FLETE } });
    const soja = await prisma.productoCarga.findFirstOrThrow({ where: { nombre: "Soja" } });
    const ing = await prisma.ingresoPlanta.create({ data: { fecha: new Date("2026-12-23"), productoId: soja.id, productorId: prod.id, operacion: "ACOPIO", kgSinMerma: 30000, kgConMerma: 30000, ctg: "10200000042" } });
    respuestas.consultarCPEAutomotor = () => cpe("AC");
    respuestas.confirmarArriboCPE = () => `<respuesta><cabecera><estado>CF</estado></cabecera></respuesta>`;
    // FB-474: sin bruto, tara y humedad no se confirma (y no se le pregunta nada a ARCA)
    const antes = pedidos.length;
    expect(await confirmarArriboIngreso(ing.id, {}, u)).toMatchObject({ ok: false, error: /peso bruto y la tara/ });
    expect(await confirmarArriboIngreso(ing.id, { pesoBruto: "15000", pesoTara: "45000", humedad: "14" }, u)).toMatchObject({ ok: false, error: /mayor que la tara/ });
    expect(await confirmarArriboIngreso(ing.id, { pesoBruto: "45.000", pesoTara: "15.000" }, u)).toMatchObject({ ok: false, error: /humedad/ });
    expect(await confirmarArriboIngreso(ing.id, { pesoBruto: "45.000", pesoTara: "15.000", humedad: "80" }, u)).toMatchObject({ ok: false, error: /humedad/ });
    expect(pedidos.length).toBe(antes);
    // FB-474: con las mermas del cereal del ingreso (la de humedad, escrita a mano)
    await prisma.productoCarga.update({ where: { id: soja.id }, data: { mermaVolatil: "0.25", mermaManipuleo: "0.1" } });
    expect(await confirmarArriboIngreso(ing.id, { pesoBruto: "45.000", pesoTara: "15.000", humedad: "14,5", mermaHumedad: "1,38", volatil: "0,25", manipuleo: "0,1" }, u)).toEqual({ ok: true, estado: "CF", neto: 29481, mermaKg: 519 });
    expect(await prisma.recepcionCpe.findUniqueOrThrow({ where: { ctg: "10200000042" } })).toMatchObject({ productoId: soja.id, kgHumedad: 414, kgVolatil: 75, kgManipuleo: 30, neto: 29481 });
    await prisma.productoCarga.update({ where: { id: soja.id }, data: { mermaVolatil: null, mermaManipuleo: null } });
    expect(await prisma.recepcionCpe.findUniqueOrThrow({ where: { ctg: "10200000042" } })).toMatchObject({ bruto: 45000, tara: 15000 });
    expect(Number((await prisma.recepcionCpe.findUniqueOrThrow({ where: { ctg: "10200000042" } })).humedad)).toBe(14.5);
    expect(await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: ing.id } })).toMatchObject({ cpeBrutoDescarga: 45000, cpeTaraDescarga: 15000 });
    expect(pedidos.at(-1)!.cuerpo).toContain(`<cuitSolicitante>${CF}</cuitSolicitante><cartaPorte><tipoCPE>74</tipoCPE><sucursal>1</sucursal><nroOrden>42</nroOrden></cartaPorte>`);
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: ing.id } })).cpeArriboEn).not.toBeNull();
    // Definitiva: con la carta de porte en arribo confirmado
    expect(await confirmarDefinitivaIngreso(ing.id, { pesoBruto: "44800", pesoTara: "44900" }, u)).toMatchObject({ ok: false, error: /bruto/ });
    expect(await confirmarDefinitivaIngreso(ing.id, { pesoBruto: "44800", pesoTara: "15020" }, u)).toMatchObject({ ok: false, error: /primero hay que confirmar el arribo/ });
    respuestas.consultarCPEAutomotor = () => cpe("CF");
    respuestas.confirmacionDefinitivaCPEAutomotor = () => `<respuesta><cabecera><estado>CN</estado></cabecera></respuesta>`;
    expect(await confirmarDefinitivaIngreso(ing.id, { pesoBruto: "44800", pesoTara: "15020" }, u)).toEqual({ ok: true, estado: "CN" });
    expect(pedidos.at(-1)!.cuerpo).toContain("<pesoBrutoDescarga>44800</pesoBrutoDescarga><pesoTaraDescarga>15020</pesoTaraDescarga>");
    expect(await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: ing.id } })).toMatchObject({ cpeBrutoDescarga: 44800, cpeTaraDescarga: 15020 });
  });

  it("FB-467: lista las que llegan a nuestras plantas (con su ingreso) y confirma el arribo por CTG", async () => {
    const prod = await prisma.cliente.create({ data: { razonSocial: "Productor", cuit: FLETE } });
    const soja = await prisma.productoCarga.findFirstOrThrow({ where: { nombre: "Soja" } });
    const ing = await prisma.ingresoPlanta.create({ data: { fecha: new Date("2026-12-23"), productoId: soja.id, productorId: prod.id, operacion: "ACOPIO", kgSinMerma: 30000, kgConMerma: 30000, ctg: "10200000042" } });
    respuestas.consultarPlantas = () => `<respuesta><planta><nroPlanta>555</nroPlanta><codProvincia>12</codProvincia><codLocalidad>5544</codLocalidad></planta></respuesta>`;
    respuestas.consultarCPEPorDestino = () => `<respuesta><cartaPorte><tipoCartaPorte>74</tipoCartaPorte><nroCTG>10200000042</nroCTG><fechaPartida>2026-12-22T08:00:00</fechaPartida><estado>AC</estado></cartaPorte><cartaPorte><nroCTG>10200000099</nroCTG><fechaPartida>2026-12-23T10:00:00</fechaPartida><estado>CN</estado></cartaPorte></respuesta>`;
    const r = await cartasRecibidas("2026-12-21", "2026-12-23");
    expect(r.avisos).toEqual([]);
    expect(r.lista.map((x) => [x.ctg, x.estado, x.planta, x.ingreso?.id ?? null])).toEqual([["10200000099", "CN", 555, null], ["10200000042", "AC", 555, ing.id]]);
    expect(pedidos.find((x) => x.accion === "consultarCPEPorDestino")!.cuerpo).toContain("<planta>555</planta><fechaPartidaDesde>2026-12-21</fechaPartidaDesde><fechaPartidaHasta>2026-12-23</fechaPartidaHasta><tipoCartaPorte>74</tipoCartaPorte>");
    // sin cartas de porte en esas fechas ARCA contesta con un error, que no se muestra como problema
    respuestas.consultarCPEPorDestino = () => `<respuesta><errores><error><codigo>2100</codigo><descripcion>No se encontraron cartas de porte</descripcion></error></errores></respuesta>`;
    expect(await cartasRecibidas("2026-12-21", "2026-12-23")).toEqual({ lista: [], avisos: [] });
    // confirmar el arribo por CTG: queda anotado en el ingreso que tiene ese CTG
    respuestas.consultarCPEAutomotor = () => cpe("AC");
    respuestas.confirmarArriboCPE = () => `<respuesta><cabecera><estado>CF</estado></cabecera></respuesta>`;
    expect(await confirmarArriboCtg("10200000042", { pesoBruto: "45000", pesoTara: "15000", humedad: "13.8" }, u)).toEqual({ ok: true, estado: "CF", neto: 30000, mermaKg: 0 });
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: ing.id } })).cpeArriboEn).not.toBeNull();
    respuestas.consultarCPEAutomotor = () => cpe("CF");
    expect(await confirmarArriboCtg("10200000042", { pesoBruto: "45000", pesoTara: "15000", humedad: "13.8" }, u)).toMatchObject({ ok: false, error: /cuando está activa/ });
  });

  it("FB-468: muestra las sucursales que ya usó en ARCA, con su última carta de porte", async () => {
    await prisma.egresoPlanta.update({ where: { id: egreso }, data: { cartaPorte: "00003-77" } });
    const ult: Record<string, number> = { "1": 0, "3": 77 };
    respuestas.consultarUltNroOrden = () => { const suc = /<sucursal>(\d+)<\/sucursal>/.exec(pedidos.at(-1)!.cuerpo)![1]; return `<respuesta><nroOrden>${ult[suc] ?? 0}</nroOrden></respuesta>`; };
    expect(await sucursalesUsadas(rs)).toEqual({ ok: true, cuit: CF, usadas: [{ sucursal: 3, ultimo: 77 }], revisadas: [0, 1, 3] });
    // FB-472: la 0 (cartas de porte del campo como productor) también se revisa; si ARCA la rechaza, no corta
    ult["0"] = 7376;
    expect(await sucursalesUsadas(rs)).toMatchObject({ ok: true, usadas: [{ sucursal: 0, ultimo: 7376 }, { sucursal: 3, ultimo: 77 }] });
    respuestas.consultarUltNroOrden = () => { const suc = /<sucursal>(\d+)<\/sucursal>/.exec(pedidos.at(-1)!.cuerpo)![1]; return suc === "0" ? `<respuesta><errores><error><codigo>962</codigo><descripcion>El número de sucursal no es válido.</descripcion></error></errores></respuesta>` : `<respuesta><nroOrden>${ult[suc] ?? 0}</nroOrden></respuesta>`; };
    expect(await sucursalesUsadas(rs)).toMatchObject({ ok: true, usadas: [{ sucursal: 3, ultimo: 77 }] });
  });

  it("FB-472: la que sale del campo va con la sucursal del campo; la de la planta, con la otra", async () => {
    await prisma.razonSocial.update({ where: { id: rs }, data: { sucursalCpe: 1, sucursalCpeCampo: 0 } });
    respuestas.consultarUltNroOrden = () => `<respuesta><nroOrden>7376</nroOrden></respuesta>`;
    expect(await emitirCartaPorte({ ...form({ origenTipo: "CAMPO", origenPlanta: "" }), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: true });
    expect(pedidos.find((p) => p.accion === "consultarUltNroOrden")!.cuerpo).toContain("<sucursal>0</sucursal>");
    expect(pedidos.find((p) => p.accion === "autorizarCPEAutomotor")!.cuerpo).toContain("<sucursal>0</sucursal><nroOrden>7377</nroOrden>");
    expect(await prisma.cartaPorteEmitida.findFirstOrThrow()).toMatchObject({ sucursal: 0, nroOrden: 7377 });
    const r = await revisarCartaPorte({ ...form(), razonSocialId: String(rs) });
    expect(r.ok && r.resumen[0]).toMatch(/con la sucursal 1 · sale de la planta 1234/);
  });

  it("FB-466: la de prueba va al ambiente de pruebas con su certificado, no se carga en el egreso ni impide la real", async () => {
    delete process.env.ARCA_AMBIENTE; // el sistema en producción
    try {
      // (el certificado de antes quedó en la carpeta de pruebas; el de producción todavía no está)
      expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: false, error: /conectada con ARCA/ });
      let ult = 41; // ARCA cuenta los números de orden de cada ambiente por separado
      respuestas.consultarUltNroOrden = () => `<respuesta><nroOrden>${ult++}</nroOrden></respuesta>`;
      const urls: string[] = [];
      const enviar = transporte.enviar;
      transporte.enviar = async (url, accion, cuerpo) => { urls.push(url); return enviar(url, accion, cuerpo); };
      const r = await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso), ambiente: "homologacion" }, u);
      expect(r).toMatchObject({ ok: true, ctg: "10200000042", prueba: true });
      expect(urls.every((x) => /homo|qaext/.test(x))).toBe(true);
      expect(await prisma.cartaPorteEmitida.findFirstOrThrow({ where: { egresoId: egreso } })).toMatchObject({ ambiente: "homologacion", estado: "AC" });
      expect(await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: egreso } })).toMatchObject({ ctg: null, cartaPorte: null });
      // otra de prueba se puede; y la real también (con el certificado de producción)
      expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso), ambiente: "homologacion" }, u)).toMatchObject({ ok: true });
      await generarPedido(CF, "Campo Fértil SRL", "produccion");
      await guardarCertificado(CF, (await openssl(["req", "-x509", "-key", rutaDisco(archivos(CF, "produccion").clave), "-subj", `/CN=erp${CF}`, "-days", "30"])).toString(), "produccion");
      urls.length = 0;
      expect(await emitirCartaPorte({ ...form(), razonSocialId: String(rs), egresoId: String(egreso) }, u)).toMatchObject({ ok: true, prueba: false });
      expect(urls.some((x) => /homo|qaext/.test(x))).toBe(false);
      expect(await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: egreso } })).toMatchObject({ ctg: "10200000042" });
    } finally { process.env.ARCA_AMBIENTE = "homologacion"; }
  });
});

describe("FB-465: datos propuestos para la carta de porte", () => {
  it("la cosecha sale de la campaña o, si no hay, de la fecha según el cultivo; las patentes del texto", async () => {
    const { cosechaDe, patentes } = await import("@/lib/arca/prefillCpe");
    expect(cosechaDe("Soja 2025/2026", new Date("2026-12-10"), "Soja")).toBe("2526");
    expect(cosechaDe(null, new Date("2026-12-10"), "Soja")).toBe("2526");
    expect(cosechaDe(null, new Date("2026-05-10"), "Maíz")).toBe("2526");
    expect(cosechaDe(null, new Date("2027-02-10"), "Soja")).toBe("2526");
    expect(cosechaDe(null, new Date("2026-12-10"), "Trigo pan")).toBe("2627");
    expect(cosechaDe(null, new Date("2027-01-10"), "Colza")).toBe("2627");
    expect(cosechaDe(null, new Date("2026-07-10"), "Trigo")).toBe("2526");
    expect(patentes("ab 123 cd / AA111BB")).toEqual(["AB123CD", "AA111BB"]);
    expect(patentes("ABC123")).toEqual(["ABC123"]);
  });
});
