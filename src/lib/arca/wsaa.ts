// FB-285: autenticación en ARCA (WSAA). Se firma un pedido de acceso con el certificado del CUIT y ARCA devuelve un
// ticket (token + sign) que dura ~12 h. El ticket se guarda en el servidor y se reusa: ARCA rechaza pedir otro mientras
// el anterior siga vigente. FB-453: en la nube el ticket queda en la base, compartido por todas las instancias.
import { guardarArchivo, leerTexto } from "@/lib/archivosServidor";
import { ambienteArca, archivos, URLS, type Ambiente } from "./config";
import { firmarCms } from "./cripto";
import { respuestaSoap, sobre, transporte } from "./soap";
import { leerXml, texto, buscar } from "./xml";

export interface Ticket { token: string; sign: string; vence: string }

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function pedidoAcceso(servicio: string, ahora = new Date()) {
  return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId><generationTime>${iso(new Date(ahora.getTime() - 10 * 60000))}</generationTime><expirationTime>${iso(new Date(ahora.getTime() + 10 * 60000))}</expirationTime></header><service>${servicio}</service></loginTicketRequest>`;
}

export async function obtenerTicket(cuit: string, servicio = "wscpe", amb: Ambiente = ambienteArca(), ahora = new Date()): Promise<Ticket> {
  const a = archivos(cuit, amb);
  const guardado = await leerTexto(a.ticket(servicio)).then((x) => (x ? (JSON.parse(x) as Ticket) : null), () => null);
  if (guardado && new Date(guardado.vence).getTime() - ahora.getTime() > 5 * 60000) return guardado;
  const [crt, clave] = await Promise.all([leerTexto(a.certificado), leerTexto(a.clave)]);
  if (!crt || !clave) throw new Error(`El CUIT ${cuit} no tiene el certificado de ARCA cargado (Configuración → ARCA)`);
  const cms = firmarCms(crt, clave, pedidoAcceso(servicio, ahora), ahora).toString("base64");
  let xml: string;
  try {
    xml = await transporte.enviar(URLS[amb].wsaa, "", sobre("http://wsaa.view.sua.dvadac.desein.afip.gov", `<ns:loginCms><ns:in0>${cms}</ns:in0></ns:loginCms>`));
    const r = respuestaSoap(xml);
    const ret = texto(r, "loginCmsReturn");
    if (!ret) throw new Error("ARCA no devolvió el ticket de acceso");
    const t = leerXml(ret);
    const ticket = { token: texto(t, "token") ?? "", sign: texto(t, "sign") ?? "", vence: texto(buscar(t, "header"), "expirationTime") ?? "" };
    if (!ticket.token || !ticket.sign) throw new Error("ARCA no devolvió el ticket de acceso");
    await guardarArchivo(a.ticket(servicio), JSON.stringify(ticket));
    return ticket;
  } catch (e) {
    const m = (e as Error).message;
    if (/ya posee un TA valido/i.test(m)) throw new Error("ARCA dice que ya hay un acceso vigente pedido desde otro lado con este certificado. Probá de nuevo en unas horas (vence a las 12 h).");
    if (/no autorizado|notAuthorized|cms.cert/i.test(m) && /servicio|service/i.test(m)) throw new Error(`El certificado no tiene habilitado el servicio de Carta de Porte en ARCA: ${m}`);
    throw e;
  }
}
