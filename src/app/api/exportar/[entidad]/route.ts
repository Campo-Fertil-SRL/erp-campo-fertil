import { NextResponse } from "next/server";
import { camposFiltrables, claveFiltro, whereFiltrosCampo } from "@/lib/entidades/filtros";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { listar } from "@/lib/entidades/servicio";
import { valorExportable } from "@/lib/entidades/presentacion";
import { auditar } from "@/lib/auditoria";
import { aCsv } from "@/lib/csv";
import { COLUMNAS_CAMPOS, exportarCampos } from "@/lib/agro/importarCamposLotes";

export async function GET(req: Request, { params }: { params: Promise<{ entidad: string }> }) {
  const def = obtenerEntidad((await params).entidad);
  if (!def) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, permisoDe(def, "exportar"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  // Campos: en el mismo formato que la importación de campos (FB-080), para completarlo y volver a subirlo
  if (def.slug === "campos") {
    const filas = await exportarCampos();
    await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "campos", despues: { filas: filas.length } });
    return new NextResponse(aCsv(COLUMNAS_CAMPOS, filas), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="campos-${new Date().toISOString().slice(0, 10)}.csv"` } });
  }
  const url = new URL(req.url);
  const estado = (url.searchParams.get("estado") ?? "activos") as "activos" | "inactivos" | "todos";
  // FB-206: los filtros por campo que se usaron en el listado
  const sp = Object.fromEntries(url.searchParams.entries());
  const extra = whereFiltrosCampo(def, sp, camposFiltrables(def).map(claveFiltro));
  const { filas } = await listar(def, { q: url.searchParams.get("q") ?? undefined, estado, porPagina: 5000, desde: url.searchParams.get("desde") ?? undefined, hasta: url.searchParams.get("hasta") ?? undefined, extra });
  const campos = def.campos;
  const csv = aCsv(
    [...campos.map((c) => c.etiqueta), "Activo"],
    filas.map((f) => [...campos.map((c) => valorExportable(c, f, c.nombre)), f.activo === false ? "No" : "Sí"]),
  );
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: def.slug, despues: { registros: filas.length, estado } });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${def.slug}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
