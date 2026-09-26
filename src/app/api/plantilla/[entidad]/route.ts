import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { plantillaCsv } from "@/lib/importacion";

/** Plantilla para importar un maestro (CSV con separador ;, se abre directo con Excel). */
export async function GET(_req: Request, { params }: { params: Promise<{ entidad: string }> }) {
  const def = obtenerEntidad((await params).entidad);
  if (!def) return NextResponse.json({ error: "Módulo inexistente" }, { status: 404 });
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, permisoDe(def, "crear"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return new NextResponse(plantillaCsv(def), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="plantilla-${def.slug}.csv"` },
  });
}
