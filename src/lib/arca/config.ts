// FB-285: conexión con ARCA (ex AFIP). El certificado y la clave privada de cada CUIT viven en el servidor: en la
// carpeta de archivos de la app (STORAGE_DIR/arca/<ambiente>/) o, en la nube, cifrados en la base (FB-453, ver
// archivosServidor.ts); nunca en GitHub. ARCA_AMBIENTE elige producción (predeterminado) u homologación (pruebas).
// FB-453: la clave, el pedido y la firma se hacen con Node (cripto.ts), sin el programa openssl.
import { borrarArchivo, existeArchivo, guardarArchivo, leerTexto } from "@/lib/archivosServidor";
import { datosCertificado, nuevaClave, pedidoCertificado } from "./cripto";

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

/** Nombres (claves) de los archivos de un CUIT en el almacenamiento del servidor. */
export const archivos = (cuit: string, amb: Ambiente = ambienteArca()) => {
  const d = `arca/${amb}`, c = soloDigitos(cuit);
  return { clave: `${d}/${c}.key`, pedido: `${d}/${c}.csr`, certificado: `${d}/${c}.crt`, ticket: (servicio: string) => `${d}/ta-${c}-${servicio}.json`, granos: `${d}/granos-${c}.json` };
};

export interface EstadoCertificado { cuit: string; tieneClave: boolean; tienePedido: boolean; certificado: { sujeto: string; vence: Date; coincide: boolean } | null }

export async function estadoCertificado(cuit: string, amb: Ambiente = ambienteArca()): Promise<EstadoCertificado> {
  const a = archivos(cuit, amb);
  const [clave, tienePedido, crt] = await Promise.all([leerTexto(a.clave), existeArchivo(a.pedido), leerTexto(a.certificado)]);
  let certificado: EstadoCertificado["certificado"] = null;
  if (crt) { try { certificado = datosCertificado(crt, clave); } catch { certificado = null; } }
  return { cuit: soloDigitos(cuit), tieneClave: !!clave, tienePedido, certificado };
}

const asciiSeguro = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 .\-]/g, "").trim().slice(0, 60) || "Empresa";

/**
 * Genera la clave privada (si no hay) y el pedido de certificado (CSR) para ese CUIT. La clave no sale nunca del
 * servidor; el pedido se descarga y se sube en ARCA («Administración de certificados digitales»).
 */
export async function generarPedido(cuit: string, empresa: string, amb: Ambiente = ambienteArca()) {
  if (!cuitValido(cuit)) throw new Error("El CUIT no es válido");
  const a = archivos(cuit, amb);
  let clave = await leerTexto(a.clave);
  if (!clave) { clave = nuevaClave(); await guardarArchivo(a.clave, clave); }
  const c = soloDigitos(cuit);
  const csr = pedidoCertificado(clave, { pais: "AR", organizacion: asciiSeguro(empresa), nombreComun: `erp${c}`, numeroSerie: `CUIT ${c}` });
  await guardarArchivo(a.pedido, csr);
  return csr;
}

/** Guarda el certificado que devuelve ARCA, verificando que sea un certificado válido y que corresponda a la clave. */
export async function guardarCertificado(cuit: string, pem: string, amb: Ambiente = ambienteArca()) {
  const a = archivos(cuit, amb);
  const clave = await leerTexto(a.clave);
  if (!clave) throw new Error("Primero generá el pedido de certificado para este CUIT");
  const limpio = pem.replace(/\r/g, "").trim();
  if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(limpio)) throw new Error("El archivo no es un certificado (.crt) de ARCA");
  let coincide: boolean;
  try { coincide = datosCertificado(limpio, clave).coincide; } catch { throw new Error("No se pudo leer el certificado"); }
  if (!coincide) throw new Error("Ese certificado no corresponde al pedido generado en este sistema para este CUIT");
  await guardarArchivo(a.certificado, limpio + "\n");
  await borrarArchivo(a.ticket("wscpe"));
}
