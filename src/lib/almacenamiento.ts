// Capa de almacenamiento de archivos adjuntos (fotos, tickets, facturas, documentos).
// En la base se guarda SOLO la clave relativa (ej. "viajes/2026/09/uuid.jpg"), nunca rutas
// del sistema operativo. Cambiar de disco local a S3 o compatible = cambiar STORAGE_DRIVER.
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export interface Almacenamiento {
  guardar(carpeta: string, nombreOriginal: string, contenido: Buffer): Promise<string>;
  leer(clave: string): Promise<Buffer>;
  eliminar(clave: string): Promise<void>;
}

const EXT_PERMITIDAS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".pdf"]);

/** Genera una clave segura: sin rutas absolutas ni "..", con nombre aleatorio. */
export function generarClave(carpeta: string, nombreOriginal: string, fecha = new Date()): string {
  const ext = path.extname(nombreOriginal).toLowerCase();
  if (!EXT_PERMITIDAS.has(ext)) throw new Error("Tipo de archivo no permitido");
  const limpia = carpeta.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!limpia) throw new Error("Carpeta inválida");
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${limpia}/${fecha.getUTCFullYear()}/${mes}/${randomUUID()}${ext}`;
}

function rutaSegura(base: string, clave: string): string {
  if (!/^[a-z0-9_-]+\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.[a-z]+$/.test(clave)) throw new Error("Clave de archivo inválida");
  const ruta = path.resolve(base, clave);
  if (!ruta.startsWith(path.resolve(base) + path.sep)) throw new Error("Clave de archivo inválida");
  return ruta;
}

export class AlmacenamientoLocal implements Almacenamiento {
  constructor(private base: string) {}
  async guardar(carpeta: string, nombreOriginal: string, contenido: Buffer) {
    const clave = generarClave(carpeta, nombreOriginal);
    const ruta = rutaSegura(this.base, clave);
    await mkdir(path.dirname(ruta), { recursive: true });
    await writeFile(ruta, contenido, { flag: "wx" });
    return clave;
  }
  leer(clave: string) {
    return readFile(rutaSegura(this.base, clave));
  }
  async eliminar(clave: string) {
    await unlink(rutaSegura(this.base, clave));
  }
}

let instancia: Almacenamiento | null = null;
export function almacenamiento(): Almacenamiento {
  if (instancia) return instancia;
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver === "local") return (instancia = new AlmacenamientoLocal(process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage")));
  // "s3": se implementará con un cliente compatible S3 (AWS, DigitalOcean Spaces, MinIO) cuando se migre a VPS.
  throw new Error(`STORAGE_DRIVER no soportado todavía: ${driver}`);
}
