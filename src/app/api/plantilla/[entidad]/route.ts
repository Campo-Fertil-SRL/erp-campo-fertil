import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { plantillaCsv, plantillaVehiculos } from "@/lib/importacion";

/** Plantilla para importar un maestro (CSV con separador ;, se abre directo con Excel). */
export async function GET(_req: Request, { params }: { params: Promise<{ entidad: string }> }) {
  const slug = (await params).entidad;
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (slug === "vehiculos") {
    if (!tienePermiso(u, ["camiones.crear", "acoplados.crear"])) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
    return new NextResponse(plantillaVehiculos(obtenerEntidad("camiones")!, obtenerEntidad("acoplados")!), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="plantilla-tractores-y-acoplados.csv"' },
    });
  }
  const def = obtenerEntidad(slug);
  if (!def) return NextResponse.json({ error: "Módulo inexistente" }, { status: 404 });
  if (!tienePermiso(u, permisoDe(def, "crear"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return new NextResponse(plantillaCsv(def), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="plantilla-${def.slug}.csv"` },
  });
}
