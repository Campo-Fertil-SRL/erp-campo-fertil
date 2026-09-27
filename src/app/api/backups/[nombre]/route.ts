import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { NOMBRE_BACKUP, dirBackups } from "@/lib/backups";

/** Descarga de un backup (contiene todos los datos): solo con configuracion.configurar y queda auditada. */
export async function GET(_req: Request, { params }: { params: Promise<{ nombre: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "configuracion.configurar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { nombre } = await params;
  if (!NOMBRE_BACKUP.test(nombre)) return NextResponse.json({ error: "Archivo inválido" }, { status: 400 });
  const ruta = path.join(dirBackups(), nombre);
  let tam: number;
  try { tam = (await stat(ruta)).size; } catch { return NextResponse.json({ error: "No existe" }, { status: 404 }); }
  await auditar({ usuarioId: u.id, operacion: "DESCARGAR_BACKUP", modulo: "configuracion", despues: { archivo: nombre } });
  return new NextResponse(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: { "Content-Type": "application/sql", "Content-Length": String(tam), "Content-Disposition": `attachment; filename="${nombre}"`, "Cache-Control": "no-store" },
  });
}
