// FB-285: POST SOAP a ARCA. Se usa node:https (no fetch) porque algunos servidores de ARCA todavía negocian claves que
// OpenSSL 3 rechaza por defecto («dh key too small»): se baja el nivel de seguridad solo para estos pedidos.
import https from "node:https";
import { leerXml, texto, buscar, type NodoXml } from "./xml";

export type EnviarSoap = (url: string, accion: string, cuerpo: string) => Promise<string>;

export const enviarSoapHttps: EnviarSoap = (url, accion, cuerpo) => new Promise((ok, mal) => {
  const u = new URL(url);
  const req = https.request({
    hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: "POST", ciphers: "DEFAULT@SECLEVEL=1", timeout: 30000,
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${accion}"`, "Content-Length": Buffer.byteLength(cuerpo) },
  }, (res) => {
    const partes: Buffer[] = [];
    res.on("data", (d: Buffer) => partes.push(d));
    res.on("end", () => {
      const cuerpoR = Buffer.concat(partes).toString("utf8");
      // FB-398: si ARCA responde con un error HTTP que no es SOAP (página de error, servicio caído), se dice cuál
      if ((res.statusCode ?? 200) >= 400 && !/Envelope/i.test(cuerpoR)) {
        console.error(`[arca] ${u.hostname} HTTP ${res.statusCode}: ${cuerpoR.slice(0, 2000)}`);
        return mal(new Error(`ARCA (${u.hostname}) respondió con error HTTP ${res.statusCode}${resumenRespuesta(cuerpoR) ? `: ${resumenRespuesta(cuerpoR)}` : ""}`));
      }
      ok(cuerpoR);
    });
  });
  req.on("timeout", () => req.destroy(new Error("ARCA no respondió (tiempo agotado)")));
  req.on("error", (e) => mal(new Error(`No se pudo conectar con ARCA: ${e.message}`)));
  req.end(cuerpo);
});

/** Lo que se usa para hablar con ARCA (se reemplaza en las pruebas). */
export const transporte: { enviar: EnviarSoap } = { enviar: enviarSoapHttps };

export const sobre = (ns: string, cuerpo: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="${ns}"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;

/** Lee la respuesta; si es un SOAP Fault, lanza su mensaje. */
export function respuestaSoap(xml: string): NodoXml {
  const r = leerXml(xml);
  const falla = buscar(r, "Fault");
  if (falla) throw new Error(texto(falla, "faultstring") ?? "ARCA devolvió un error");
  if (!buscar(r, "Body")) {
    console.error(`[arca] respuesta inesperada: ${xml.slice(0, 2000)}`);
    throw new Error(`ARCA devolvió una respuesta inesperada: ${resumenRespuesta(xml) || "(vacía)"}`); // FB-398: con lo que dijo
  }
  return r;
}

/** FB-398: texto corto de una respuesta (sin etiquetas) para mostrar en el error. */
export function resumenRespuesta(t: string) {
  const titulo = t.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
  const plano = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return (titulo && !plano.startsWith(titulo) ? `${titulo} · ${plano}` : plano).slice(0, 200);
}
