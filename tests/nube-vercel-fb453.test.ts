import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { archivos, estadoCertificado, generarPedido, guardarCertificado } from "@/lib/arca/config";
import { obtenerTicket } from "@/lib/arca/wsaa";
import { transporte, enviarSoapHttps } from "@/lib/arca/soap";
import { driverArchivos, guardarArchivo, leerTexto, listarArchivosDisco } from "@/lib/archivosServidor";
import { estadoMail, guardarConfigMail, leerConfigMail } from "@/lib/mail";
import { autorizadoCron } from "@/lib/cron";

function openssl(args: string[], entrada?: string | Buffer): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const p = execFile("openssl", args, { encoding: "buffer" }, (e, out, err) => (e ? mal(new Error(`openssl: ${String(err || e.message).trim()}`)) : ok(out)));
    if (entrada !== undefined) p.stdin?.end(entrada); else p.stdin?.end();
  });
}
const CUIT = "30712345671";
const ticketXml = `<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>T1</token><sign>S1</sign></credentials></loginTicketResponse>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

describe("FB-453: el ERP en la nube (Vercel + Neon) guarda ARCA y el mail en la base, cifrados", () => {
  const antes = { ...process.env };
  let dir = "";
  const pedidos: string[] = [];
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "nube-")); });
  afterAll(() => {
    for (const k of ["ARCHIVOS_DRIVER", "ERP_CLAVE_ARCHIVOS", "ARCA_AMBIENTE", "ARCA_DIR", "MAIL_DIR", "CRON_SECRET", "VERCEL"]) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
    transporte.enviar = enviarSoapHttps;
    rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    process.env.ARCHIVOS_DRIVER = "base"; process.env.ERP_CLAVE_ARCHIVOS = "clave-de-prueba-larga-1234"; process.env.ARCA_AMBIENTE = "homologacion";
    await prisma.archivoServidor.deleteMany();
    pedidos.length = 0;
    transporte.enviar = async (url, _a, cuerpo) => { pedidos.push(cuerpo); return `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><loginCmsResponse><loginCmsReturn>${esc(ticketXml)}</loginCmsReturn></loginCmsResponse></soap:Body></soap:Envelope>`; };
  });

  it("en Vercel usa la base salvo que se pida el disco", () => {
    delete process.env.ARCHIVOS_DRIVER; delete process.env.VERCEL;
    expect(driverArchivos()).toBe("disco");
    process.env.VERCEL = "1";
    expect(driverArchivos()).toBe("base");
    process.env.ARCHIVOS_DRIVER = "disco";
    expect(driverArchivos()).toBe("disco");
    delete process.env.VERCEL;
  });

  it("ARCA completo sin disco: clave, pedido, certificado y acceso firmado; nada legible en la base", async () => {
    const csr = await generarPedido(CUIT, "Campo Fértil SRL");
    await openssl(["req", "-verify", "-noout"], csr);
    const k = path.join(dir, "k.pem");
    writeFileSync(k, (await leerTexto(archivos(CUIT).clave))!);
    const crt = (await openssl(["req", "-x509", "-key", k, "-subj", `/CN=erp${CUIT}`, "-days", "30"])).toString();
    await guardarCertificado(CUIT, crt);
    expect((await estadoCertificado(CUIT)).certificado?.coincide).toBe(true);
    const t = await obtenerTicket(CUIT);
    expect(t.token).toBe("T1");
    await obtenerTicket(CUIT); // el ticket guardado en la base se reusa
    expect(pedidos).toHaveLength(1);
    const cms = /<ns:in0>([^<]+)<\/ns:in0>/.exec(pedidos[0])![1];
    expect((await openssl(["cms", "-verify", "-noverify", "-inform", "DER"], Buffer.from(cms, "base64"))).toString()).toContain("<service>wscpe</service>");
    const filas = await prisma.archivoServidor.findMany({ orderBy: { clave: "asc" } });
    expect(filas.map((f) => f.clave)).toEqual([`arca/homologacion/${CUIT}.crt`, `arca/homologacion/${CUIT}.csr`, `arca/homologacion/${CUIT}.key`, `arca/homologacion/ta-${CUIT}-wscpe.json`]);
    for (const f of filas) expect(Buffer.from(f.contenido).toString("latin1")).not.toMatch(/BEGIN|PRIVATE|token/);
  });

  it("la cuenta de mail queda cifrada; con otra clave no se puede leer", async () => {
    await guardarConfigMail({ host: "smtp.gmail.com", puerto: "465", usuario: "erp@campo.com", clave: "abcd efgh", remitente: "ERP" });
    expect(await estadoMail()).toMatchObject({ configurado: true, usuario: "erp@campo.com" });
    const f = await prisma.archivoServidor.findUniqueOrThrow({ where: { clave: "mail/config.json" } });
    expect(Buffer.from(f.contenido).toString("latin1")).not.toContain("abcdefgh");
    process.env.ERP_CLAVE_ARCHIVOS = "otra-clave-distinta-9999";
    expect(await leerConfigMail()).toBeNull();
    delete process.env.ERP_CLAVE_ARCHIVOS;
    await expect(guardarArchivo("mail/config.json", "x")).rejects.toThrow(/ERP_CLAVE_ARCHIVOS/);
  });

  it("lista los archivos del disco para mudarlos y rechaza nombres raros", async () => {
    process.env.ARCHIVOS_DRIVER = "disco"; process.env.ARCA_DIR = path.join(dir, "arca"); process.env.MAIL_DIR = path.join(dir, "mail");
    await guardarArchivo("arca/produccion/30712345671.key", "k");
    await guardarArchivo("mail/config.json", "{}");
    expect(await listarArchivosDisco()).toEqual(["arca/produccion/30712345671.key", "mail/config.json"]);
    await expect(guardarArchivo("arca/../../etc/passwd", "x")).rejects.toThrow(/inválido/);
    await expect(guardarArchivo("otra/cosa", "x")).rejects.toThrow(/inválido/);
  });

  it("las tareas programadas solo aceptan el secreto de Vercel", () => {
    delete process.env.CRON_SECRET;
    expect(autorizadoCron(new Request("http://x/api/cron/cotizaciones", { headers: { authorization: "Bearer algo" } }))).toBe(false);
    process.env.CRON_SECRET = "secreto-cron-123";
    expect(autorizadoCron(new Request("http://x", { headers: { authorization: "Bearer secreto-cron-123" } }))).toBe(true);
    expect(autorizadoCron(new Request("http://x", { headers: { authorization: "Bearer otro" } }))).toBe(false);
    expect(autorizadoCron(new Request("http://x"))).toBe(false);
  });
});
