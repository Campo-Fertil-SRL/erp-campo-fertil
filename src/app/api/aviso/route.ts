import { NextResponse } from "next/server";
import { obtenerUsuario } from "@/lib/auth";
import { avisoPendiente } from "@/lib/conectados";

export const dynamic = "force-dynamic";

/**
 * FB-286: aviso de actualización pendiente (lo consulta cada pantalla abierta cada 30 s; eso marca la sesión como activa).
 * Lo ve cualquier usuario con sesión: no pide un permiso en particular.
 */
export async function GET() {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ sesion: false, aviso: null }, { status: 401 });
  const a = await avisoPendiente();
  return NextResponse.json({
    sesion: true,
    aviso: a ? { id: a.id, mensaje: a.mensaje, hora: a.hora.toISOString(), cerrar: a.cerrarSesiones, soyQuienAvisa: a.usuarioId === u.id, ahora: new Date().toISOString() } : null,
  });
}
