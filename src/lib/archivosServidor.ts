// FB-453: archivos chicos de configuración del servidor (certificado y clave de ARCA, tickets de acceso, cuenta de mail).
// En Docker/VPS van en la carpeta de archivos (STORAGE_DIR), como siempre. En la nube (Vercel) no hay disco que dure:
// van en la base, en la tabla archivos_servidor, CIFRADOS con ERP_CLAVE_ARCHIVOS (AES-256-GCM), así la base sola no
// alcanza para leer la clave privada de ARCA ni la contraseña del mail. Nunca en GitHub.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";

export type DriverArchivos = "disco" | "base";
/** En Vercel van a la base salvo que se pida el disco; en cualquier otro lado, al disco salvo ARCHIVOS_DRIVER=base. */
export const driverArchivos = (): DriverArchivos =>
  process.env.ARCHIVOS_DRIVER === "base" || (process.env.VERCEL && process.env.ARCHIVOS_DRIVER !== "disco") ? "base" : "disco";

const CLAVE_VALIDA = /^(arca|mail)(\/[a-z0-9][a-z0-9._-]*)+$/;
function validar(clave: string) {
  if (!CLAVE_VALIDA.test(clave) || clave.includes("..")) throw new Error(`Nombre de archivo del servidor inválido: ${clave}`);
  return clave;
}

const storage = () => process.env.STORAGE_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "storage");
/** Ruta en disco (respeta ARCA_DIR y MAIL_DIR, como antes). */
export function rutaDisco(clave: string) {
  const [raiz, ...resto] = validar(clave).split("/");
  const base = raiz === "arca" ? process.env.ARCA_DIR ?? path.join(storage(), "arca") : process.env.MAIL_DIR ?? path.join(storage(), "mail");
  return path.join(base, ...resto);
}

function llave() {
  const k = process.env.ERP_CLAVE_ARCHIVOS;
  if (!k || k.length < 16) throw new Error("Falta configurar ERP_CLAVE_ARCHIVOS (clave para cifrar los archivos del servidor en la base)");
  return createHash("sha256").update(k).digest();
}
export function cifrar(datos: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", llave(), iv);
  const cuerpo = Buffer.concat([c.update(datos), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), cuerpo]);
}
export function descifrar(datos: Buffer) {
  const d = createDecipheriv("aes-256-gcm", llave(), datos.subarray(0, 12));
  d.setAuthTag(datos.subarray(12, 28));
  try { return Buffer.concat([d.update(datos.subarray(28)), d.final()]); }
  catch { throw new Error("No se pudo descifrar un archivo del servidor: ERP_CLAVE_ARCHIVOS no es la misma con la que se guardó"); }
}

export async function leerArchivo(clave: string): Promise<Buffer | null> {
  if (driverArchivos() === "disco") return fs.readFile(rutaDisco(clave)).catch(() => null);
  const f = await prisma.archivoServidor.findUnique({ where: { clave: validar(clave) } });
  return f ? descifrar(Buffer.from(f.contenido)) : null;
}
export const leerTexto = async (clave: string) => (await leerArchivo(clave))?.toString("utf8") ?? null;
export const existeArchivo = async (clave: string) =>
  driverArchivos() === "disco" ? fs.access(rutaDisco(clave)).then(() => true, () => false) : (await prisma.archivoServidor.count({ where: { clave: validar(clave) } })) > 0;

export async function guardarArchivo(clave: string, contenido: string | Buffer) {
  const datos = Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido, "utf8");
  if (driverArchivos() === "disco") {
    const ruta = rutaDisco(clave);
    await fs.mkdir(path.dirname(ruta), { recursive: true, mode: 0o700 });
    await fs.writeFile(ruta, datos, { mode: 0o600 });
    return;
  }
  const cont = new Uint8Array(cifrar(datos));
  await prisma.archivoServidor.upsert({ where: { clave: validar(clave) }, create: { clave, contenido: cont }, update: { contenido: cont, actualizadoEn: new Date() } });
}

export async function borrarArchivo(clave: string) {
  if (driverArchivos() === "disco") await fs.rm(rutaDisco(clave), { force: true });
  else await prisma.archivoServidor.deleteMany({ where: { clave: validar(clave) } });
}

/** Todos los archivos que hay en el disco (para pasarlos a la base al mudarse a la nube). */
export async function listarArchivosDisco(): Promise<string[]> {
  const r: string[] = [];
  const recorrer = async (raiz: "arca" | "mail", dir: string, prefijo: string) => {
    const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const it of items) {
      const clave = `${prefijo}/${it.name}`;
      if (it.isDirectory()) await recorrer(raiz, path.join(dir, it.name), clave);
      else if (it.isFile() && CLAVE_VALIDA.test(clave)) r.push(clave);
    }
  };
  await recorrer("arca", process.env.ARCA_DIR ?? path.join(storage(), "arca"), "arca");
  await recorrer("mail", process.env.MAIL_DIR ?? path.join(storage(), "mail"), "mail");
  return r.sort();
}
