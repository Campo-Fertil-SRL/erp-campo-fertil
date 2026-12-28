// FB-453: criptografía de ARCA sin el programa openssl (en Vercel no está instalado). Con lo que trae Node: la clave
// RSA, el pedido de certificado (CSR, PKCS#10) y la firma CMS/PKCS#7 del pedido de acceso al WSAA, armados en DER a
// mano. Las pruebas verifican todo con openssl (req -verify y cms -verify), que es lo que acepta ARCA.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, X509Certificate } from "node:crypto";

// ── DER mínimo ──
function largo(n: number) {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag: number, ...partes: Buffer[]) => { const c = Buffer.concat(partes); return Buffer.concat([Buffer.from([tag]), largo(c.length), c]); };
const seq = (...p: Buffer[]) => tlv(0x30, ...p);
const conjunto = (...p: Buffer[]) => tlv(0x31, ...p);
const entero = (n: number) => tlv(0x02, Buffer.from([n]));
const NULO = Buffer.from([0x05, 0x00]);
const octetos = (b: Buffer) => tlv(0x04, b);
const bits = (b: Buffer) => tlv(0x03, Buffer.from([0]), b);
const explicito = (n: number, ...p: Buffer[]) => tlv(0xa0 + n, ...p);
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));
const imprimible = (s: string) => tlv(0x13, Buffer.from(s, "ascii"));
function oid(s: string) {
  const p = s.split(".").map(Number);
  const b = [40 * p[0] + p[1]];
  for (const x of p.slice(2)) {
    const t = [x & 0x7f];
    for (let v = Math.floor(x / 128); v > 0; v = Math.floor(v / 128)) t.unshift(0x80 | (v & 0x7f));
    b.push(...t);
  }
  return tlv(0x06, Buffer.from(b));
}
function horaUtc(d: Date) {
  const dd = (n: number) => String(n).padStart(2, "0");
  return tlv(0x17, Buffer.from(`${dd(d.getUTCFullYear() % 100)}${dd(d.getUTCMonth() + 1)}${dd(d.getUTCDate())}${dd(d.getUTCHours())}${dd(d.getUTCMinutes())}${dd(d.getUTCSeconds())}Z`, "ascii"));
}

interface Nodo { inicio: number; cuerpo: number; fin: number; tag: number }
function leer(b: Buffer, pos: number): Nodo {
  const tag = b[pos];
  let n = b[pos + 1], h = 2;
  if (n & 0x80) { const k = n & 0x7f; n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[pos + 2 + i]; h = 2 + k; }
  return { tag, inicio: pos, cuerpo: pos + h, fin: pos + h + n };
}
function hijos(b: Buffer, x: Nodo) {
  const r: Nodo[] = [];
  for (let p = x.cuerpo; p < x.fin; ) { const h = leer(b, p); r.push(h); p = h.fin; }
  return r;
}

const OID = {
  pais: "2.5.4.6", organizacion: "2.5.4.10", nombreComun: "2.5.4.3", numeroSerie: "2.5.4.5",
  sha256: "2.16.840.1.101.3.4.2.1", rsa: "1.2.840.113549.1.1.1", sha256ConRsa: "1.2.840.113549.1.1.11",
  datos: "1.2.840.113549.1.7.1", datosFirmados: "1.2.840.113549.1.7.2",
  tipoContenido: "1.2.840.113549.1.9.3", resumen: "1.2.840.113549.1.9.4", horaFirma: "1.2.840.113549.1.9.5",
};

const pem = (tipo: string, der: Buffer) => `-----BEGIN ${tipo}-----\n${der.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END ${tipo}-----\n`;

// ── Lo que usa ARCA ──

/** Clave privada RSA 2048 nueva (PEM PKCS#8, igual que `openssl genrsa` de OpenSSL 3). */
export function nuevaClave(): string {
  return generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }).privateKey;
}

export interface Sujeto { pais: string; organizacion: string; nombreComun: string; numeroSerie: string }

/** Pedido de certificado (CSR) firmado con la clave, con el sujeto que pide ARCA (C, O, CN, serialNumber). */
export function pedidoCertificado(clavePem: string, s: Sujeto): string {
  const clave = createPrivateKey(clavePem);
  const atributo = (o: string, v: Buffer) => conjunto(seq(oid(o), v));
  const nombre = seq(atributo(OID.pais, imprimible(s.pais)), atributo(OID.organizacion, utf8(s.organizacion)), atributo(OID.nombreComun, utf8(s.nombreComun)), atributo(OID.numeroSerie, imprimible(s.numeroSerie)));
  const spki = createPublicKey(clave).export({ type: "spki", format: "der" });
  const info = seq(entero(0), nombre, spki, Buffer.from([0xa0, 0x00]));
  const firma = sign("sha256", info, clave);
  return pem("CERTIFICATE REQUEST", seq(info, seq(oid(OID.sha256ConRsa), NULO), bits(firma)));
}

/** Datos del certificado y si corresponde a la clave. Error si el texto no es un certificado. */
export function datosCertificado(certPem: string, clavePem?: string | null) {
  const c = new X509Certificate(certPem);
  return { sujeto: c.subject.split("\n").join(", "), vence: new Date(c.validTo), coincide: clavePem ? c.checkPrivateKey(createPrivateKey(clavePem)) : false };
}

/** Firma CMS (PKCS#7 SignedData, SHA-256, con el contenido adentro), como `openssl cms -sign -nodetach -binary`. */
export function firmarCms(certPem: string, clavePem: string, contenido: string | Buffer, ahora = new Date()): Buffer {
  const datos = Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido, "utf8");
  const cert = new X509Certificate(certPem).raw;
  const raiz = leer(cert, 0);
  const tbs = hijos(cert, hijos(cert, raiz)[0]);
  const i = tbs[0].tag === 0xa0 ? 1 : 0; // versión explícita [0]
  const serie = cert.subarray(tbs[i].inicio, tbs[i].fin), emisor = cert.subarray(tbs[i + 2].inicio, tbs[i + 2].fin);
  const algSha = seq(oid(OID.sha256), NULO);
  const attrs = [
    seq(oid(OID.tipoContenido), conjunto(oid(OID.datos))),
    seq(oid(OID.horaFirma), conjunto(horaUtc(ahora))),
    seq(oid(OID.resumen), conjunto(octetos(createHash("sha256").update(datos).digest()))),
  ].sort(Buffer.compare); // DER: el SET OF va ordenado
  const firma = sign("sha256", conjunto(...attrs), createPrivateKey(clavePem));
  const firmante = seq(entero(1), seq(emisor, serie), algSha, explicito(0, ...attrs), seq(oid(OID.rsa), NULO), octetos(firma));
  const firmado = seq(entero(1), conjunto(algSha), seq(oid(OID.datos), explicito(0, octetos(datos))), explicito(0, cert), conjunto(firmante));
  return seq(oid(OID.datosFirmados), explicito(0, firmado));
}
