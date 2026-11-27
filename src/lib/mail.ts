// FB-297: envío de mails (recordatorios del calendario). La cuenta que manda los mails (servidor SMTP, usuario y
// contraseña) se carga desde Configuración → Mail y queda en la carpeta de archivos del servidor
// (STORAGE_DIR/mail/config.json), nunca en GitHub ni en la base.
import { promises as fs } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";

export interface ConfigMail { host: string; puerto: number; seguro: boolean; usuario: string; clave: string; remitente: string }
export interface Mensaje { para: string[]; asunto: string; texto: string; html?: string }
type Transporte = (cfg: ConfigMail, m: Mensaje) => Promise<void>;

const archivo = () => path.join(process.env.MAIL_DIR ?? path.join(process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage"), "mail"), "config.json");

export async function leerConfigMail(): Promise<ConfigMail | null> {
  try {
    const c = JSON.parse(await fs.readFile(archivo(), "utf8")) as ConfigMail;
    return c.host && c.usuario && c.clave ? c : null;
  } catch { return null; }
}

/** Lo que se muestra en pantalla (sin la contraseña). */
export async function estadoMail() {
  const c = await leerConfigMail();
  return c ? { configurado: true as const, host: c.host, puerto: c.puerto, seguro: c.seguro, usuario: c.usuario, remitente: c.remitente } : { configurado: false as const };
}

export const emailValido = (e: string) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e);
/** Lista de mails separada por coma, punto y coma o espacios; devuelve los válidos y los inválidos. */
export function separarEmails(txt: string | null | undefined) {
  const todos = (txt ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const unicos = [...new Set(todos)];
  return { validos: unicos.filter(emailValido), invalidos: unicos.filter((x) => !emailValido(x)) };
}

/** Guarda la cuenta de envío. Si la contraseña viene vacía se conserva la que ya estaba. */
export async function guardarConfigMail(x: { host?: string; puerto?: string; seguro?: string; usuario?: string; clave?: string; remitente?: string }) {
  const antes = await leerConfigMail();
  const host = (x.host ?? "").trim().toLowerCase(), usuario = (x.usuario ?? "").trim();
  const puerto = Number(x.puerto) || 465;
  const clave = (x.clave ?? "").replace(/\s+/g, "") || (antes && antes.usuario === usuario && antes.host === host ? antes.clave : "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error("Servidor de correo inválido (ej. smtp.gmail.com)");
  if (puerto < 1 || puerto > 65535) throw new Error("Puerto inválido");
  if (!emailValido(usuario)) throw new Error("El usuario tiene que ser la dirección de mail que envía");
  if (!clave) throw new Error("Falta la contraseña (en Gmail, una «contraseña de aplicación»)");
  const cfg: ConfigMail = { host, puerto, seguro: x.seguro ? x.seguro === "ssl" : puerto === 465, usuario, clave, remitente: (x.remitente ?? "").trim().slice(0, 80) || "ERP" };
  await fs.mkdir(path.dirname(archivo()), { recursive: true });
  await fs.writeFile(archivo(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

const smtp: Transporte = async (cfg, m) => {
  const t = nodemailer.createTransport({ host: cfg.host, port: cfg.puerto, secure: cfg.seguro, auth: { user: cfg.usuario, pass: cfg.clave }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 });
  await t.sendMail({ from: { name: cfg.remitente, address: cfg.usuario }, to: m.para, subject: m.asunto, text: m.texto, html: m.html });
};
let transporte: Transporte = smtp;
/** Solo para pruebas: reemplaza el envío real. */
export function fijarTransporteMail(t: Transporte | null) { transporte = t ?? smtp; }

export async function enviarMail(m: Mensaje) {
  const cfg = await leerConfigMail();
  if (!cfg) throw new Error("No está configurada la cuenta de mail (Configuración → Mail)");
  if (!m.para.length) throw new Error("No hay a quién mandarlo");
  await transporte(cfg, m);
}
