// Estado de los backups (Etapa 10): lee la carpeta de backups (montada de solo lectura en el contenedor de la app)
// y el estado que deja el servicio de backup automático. Nunca escribe ni borra nada.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

// (el comentario evita que el compilador intente incluir la carpeta en el paquete)
export const dirBackups = () => process.env.BACKUPS_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "backups");

/** Solo nombres generados por el ERP (evita leer cualquier otro archivo de la carpeta). */
export const NOMBRE_BACKUP = /^erp_(auto|backup|pre_actualizacion|pre_restauracion)_\d{4}-\d{2}-\d{2}_\d{4}(_\d+)?\.sql$/;
export const HORAS_ALERTA = 48;

export type TipoBackup = "auto" | "backup" | "pre_actualizacion" | "pre_restauracion";
export const NOMBRE_TIPO: Record<TipoBackup, string> = { auto: "Automático", backup: "Manual (BACKUP ERP)", pre_actualizacion: "Antes de actualizar", pre_restauracion: "Antes de restaurar" };

export interface ArchivoBackup { nombre: string; tipo: TipoBackup; bytes: number; fecha: Date }
export interface EstadoAutomatico { resultado: "ok" | "error"; fecha: Date | null; archivo: string; mensaje: string; cadaHoras: number; conservar: number; copiaExterna: boolean }

export function leerEstadoAutomatico(texto: string): EstadoAutomatico | null {
  const kv = Object.fromEntries(texto.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  if (kv.resultado !== "ok" && kv.resultado !== "error") return null;
  const f = kv.fecha ? new Date(kv.fecha) : null;
  return { resultado: kv.resultado, fecha: f && !Number.isNaN(f.getTime()) ? f : null, archivo: kv.archivo ?? "", mensaje: kv.mensaje ?? "", cadaHoras: Number(kv.cada_horas) || 24, conservar: Number(kv.conservar) || 14, copiaExterna: kv.copia_externa === "si" };
}

/** Nivel de la situación: sin backups recientes o con el último automático fallido es un problema. */
export function evaluarBackups(archivos: ArchivoBackup[], auto: EstadoAutomatico | null, ahora = new Date()) {
  const ultimo = archivos[0] ?? null;
  const horas = ultimo ? Math.floor((ahora.getTime() - ultimo.fecha.getTime()) / 3600000) : null;
  const problemas: { nivel: "critica" | "alta" | "info"; texto: string }[] = [];
  if (!ultimo) problemas.push({ nivel: "critica", texto: "No hay ningún backup en la carpeta." });
  else if (horas! >= HORAS_ALERTA) problemas.push({ nivel: "alta", texto: `El último backup es de hace ${Math.floor(horas! / 24)} día(s).` });
  if (auto?.resultado === "error") problemas.push({ nivel: "alta", texto: `El último backup automático falló: ${auto.mensaje}` });
  if (!auto) problemas.push({ nivel: "info", texto: "El backup automático todavía no corrió (se activa al iniciar el ERP con esta versión)." });
  return { ultimo, horas, problemas, ok: problemas.length === 0 };
}

export async function estadoBackups() {
  const dir = dirBackups();
  let nombres: string[];
  try { nombres = await readdir(dir); } catch { return { disponible: false as const, dir }; }
  const archivos: ArchivoBackup[] = [];
  for (const n of nombres.filter((x) => NOMBRE_BACKUP.test(x))) {
    try {
      const s = await stat(path.join(dir, n));
      archivos.push({ nombre: n, tipo: n.match(NOMBRE_BACKUP)![1] as TipoBackup, bytes: s.size, fecha: s.mtime });
    } catch { /* borrado mientras se leía */ }
  }
  archivos.sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  const auto = await readFile(path.join(dir, "estado-backup-automatico.txt"), "utf8").then(leerEstadoAutomatico, () => null);
  return { disponible: true as const, dir, archivos, auto, ...evaluarBackups(archivos, auto) };
}

export const tamano = (b: number) => (b >= 1048576 ? `${(b / 1048576).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
