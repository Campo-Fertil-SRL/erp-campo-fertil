// FB-285: conexión con ARCA (ex AFIP). El certificado y la clave privada de cada CUIT viven en el servidor, en la
// carpeta de archivos de la app (STORAGE_DIR/arca/<ambiente>/), nunca en GitHub ni en la base. ARCA_AMBIENTE elige
// producción (predeterminado) u homologación (pruebas).
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";

export type Ambiente = "produccion" | "homologacion";
export const ambienteArca = (): Ambiente => (process.env.ARCA_AMBIENTE === "homologacion" ? "homologacion" : "produccion");
// FB-398: la carta de porte se mudó a cpea-ws (manual WSCPE 2026): la dirección vieja (serviciosjava) da 404. El
// namespace de los mensajes sigue siendo el de serviciosjava. ARCA_URL_WSCPE permite cambiarla sin una versión nueva.
export const URLS = {
  // FB-469: wslpg = certificación (y liquidación) primaria de granos
  produccion: { wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms", wscpe: process.env.ARCA_URL_WSCPE || "https://cpea-ws.afip.gob.ar/wscpe/services/soap", wslpg: process.env.ARCA_URL_WSLPG || "https://serviciosjava.afip.gob.ar/wslpg/LpgService" },
  homologacion: { wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms", wscpe: process.env.ARCA_URL_WSCPE || "https://cpea-ws-qaext.afip.gob.ar/wscpe/services/soap", wslpg: process.env.ARCA_URL_WSLPG || "https://fwshomo.afip.gov.ar/wslpg/LpgService" },
};

export const soloDigitos = (cuit: string | null | undefined) => (cuit ?? "").replace(/\D/g, "");
export function cuitValido(cuit: string) {
  const c = soloDigitos(cuit);
  if (c.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const s = pesos.reduce((a, p, i) => a + p * Number(c[i]), 0);
  const v = 11 - (s % 11);
  return (v === 11 ? 0 : v === 10 ? 9 : v) === Number(c[10]);
}

export const dirArca = (amb: Ambiente = ambienteArca()) => path.join(process.env.ARCA_DIR ?? path.join(process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage"), "arca"), amb);
export const archivos = (cuit: string, amb: Ambiente = ambienteArca()) => {
  const d = dirArca(amb), c = soloDigitos(cuit);
  return { dir: d, clave: path.join(d, `${c}.key`), pedido: path.join(d, `${c}.csr`), certificado: path.join(d, `${c}.crt`), ticket: (servicio: string) => path.join(d, `ta-${c}-${servicio}.json`) };
};
export const existe = (f: string) => fs.access(f).then(() => true, () => false);

/** Corre openssl (está en la imagen del servidor). `entrada` va por stdin. */
export function openssl(args: string[], entrada?: string | Buffer): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const p = execFile("openssl", args, { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 }, (e, out, err) => (e ? mal(new Error(`openssl: ${String(err || e.message).trim()}`)) : ok(out)));
    if (entrada !== undefined) p.stdin?.end(entrada); else p.stdin?.end();
  });
}

export interface EstadoCertificado { cuit: string; tieneClave: boolean; tienePedido: boolean; certificado: { sujeto: string; vence: Date; coincide: boolean } | null }

export async function estadoCertificado(cuit: string, amb: Ambiente = ambienteArca()): Promise<EstadoCertificado> {
  const a = archivos(cuit, amb);
  const [tieneClave, tienePedido, tieneCrt] = await Promise.all([existe(a.clave), existe(a.pedido), existe(a.certificado)]);
  let certificado: EstadoCertificado["certificado"] = null;
  if (tieneCrt) {
    const info = (await openssl(["x509", "-in", a.certificado, "-noout", "-subject", "-enddate", "-modulus"])).toString();
    const sujeto = /subject\s*=\s*(.*)/.exec(info)?.[1]?.trim() ?? "";
    const vence = new Date(/notAfter=(.*)/.exec(info)?.[1]?.trim() ?? "");
    const mod = /Modulus=(\w+)/.exec(info)?.[1];
    const modClave = tieneClave ? /Modulus=(\w+)/.exec((await openssl(["rsa", "-in", a.clave, "-noout", "-modulus"])).toString())?.[1] : undefined;
    certificado = { sujeto, vence, coincide: !!mod && mod === modClave };
  }
  return { cuit: soloDigitos(cuit), tieneClave, tienePedido, certificado };
}

const asciiSeguro = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 .\-]/g, "").trim().slice(0, 60) || "Empresa";

/**
 * Genera la clave privada (si no hay) y el pedido de certificado (CSR) para ese CUIT. La clave no sale nunca del
 * servidor; el pedido se descarga y se sube en ARCA («Administración de certificados digitales»).
 */
export async function generarPedido(cuit: string, empresa: string, amb: Ambiente = ambienteArca()) {
  if (!cuitValido(cuit)) throw new Error("El CUIT no es válido");
  const a = archivos(cuit, amb);
  await fs.mkdir(a.dir, { recursive: true, mode: 0o700 });
  if (!(await existe(a.clave))) {
    await openssl(["genrsa", "-out", a.clave, "2048"]);
    await fs.chmod(a.clave, 0o600);
  }
  const sujeto = `/C=AR/O=${asciiSeguro(empresa)}/CN=erp${soloDigitos(cuit)}/serialNumber=CUIT ${soloDigitos(cuit)}`;
  await openssl(["req", "-new", "-key", a.clave, "-subj", sujeto, "-out", a.pedido]);
  return fs.readFile(a.pedido, "utf8");
}

/** Guarda el certificado que devuelve ARCA, verificando que sea un certificado válido y que corresponda a la clave. */
export async function guardarCertificado(cuit: string, pem: string, amb: Ambiente = ambienteArca()) {
  const a = archivos(cuit, amb);
  if (!(await existe(a.clave))) throw new Error("Primero generá el pedido de certificado para este CUIT");
  const limpio = pem.replace(/\r/g, "").trim();
  if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(limpio)) throw new Error("El archivo no es un certificado (.crt) de ARCA");
  const mod = /Modulus=(\w+)/.exec((await openssl(["x509", "-noout", "-modulus"], limpio).catch(() => Buffer.from(""))).toString())?.[1];
  const modClave = /Modulus=(\w+)/.exec((await openssl(["rsa", "-in", a.clave, "-noout", "-modulus"])).toString())?.[1];
  if (!mod) throw new Error("No se pudo leer el certificado");
  if (mod !== modClave) throw new Error("Ese certificado no corresponde al pedido generado en este sistema para este CUIT");
  await fs.writeFile(a.certificado, limpio + "\n", { mode: 0o600 });
  await fs.rm(a.ticket("wscpe"), { force: true });
}
