// FB-453: pasa los archivos del servidor (certificados y clave de ARCA, tickets, cuenta de mail) de la carpeta del
// VPS a la base de la nube (tabla archivos_servidor), cifrados con ERP_CLAVE_ARCHIVOS. Lo llama
// scripts/vps/llevar-a-neon.sh dentro del contenedor del ERP (que tiene la carpeta). Se puede correr más de una vez:
// cada archivo se reemplaza por la versión del disco y se verifica leyéndolo de vuelta.
import { driverArchivos, guardarArchivo, leerArchivo, listarArchivosDisco } from "@/lib/archivosServidor";

async function main() {
  if (!process.env.ERP_CLAVE_ARCHIVOS) throw new Error("Falta ERP_CLAVE_ARCHIVOS");
  process.env.ARCHIVOS_DRIVER = "disco";
  const claves = await listarArchivosDisco();
  const datos = new Map<string, Buffer>();
  for (const c of claves) datos.set(c, (await leerArchivo(c))!);
  process.env.ARCHIVOS_DRIVER = "base";
  if (driverArchivos() !== "base") throw new Error("No se pudo pasar a la base");
  let ok = 0;
  for (const [c, d] of datos) {
    await guardarArchivo(c, d);
    const vuelta = await leerArchivo(c);
    if (!vuelta || !vuelta.equals(d)) throw new Error(`El archivo ${c} no quedó igual en la base`);
    ok++;
  }
  console.log(`[ERP] Archivos del servidor pasados a la base: ${ok} de ${claves.length}${claves.length ? ` (${claves.join(", ")})` : " (no había ninguno)"}`);
  process.exit(0);
}
main().catch((e) => { console.error(`[ERP] ERROR: ${(e as Error).message}`); process.exit(1); });
