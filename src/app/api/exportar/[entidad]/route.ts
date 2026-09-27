import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { listar } from "@/lib/entidades/servicio";
import { valorExportable } from "@/lib/entidades/presentacion";
import { auditar } from "@/lib/auditoria";
import { aCsv } from "@/lib/csv";
import { COLUMNAS_EXPORTACION, exportarCamposLotes } from "@/lib/agro/importarCampos";

export async function GET(req: Request, { params }: { params: Promise<{ entidad: string }> }) {
  const def = obtenerEntidad((await params).entidad);
  if (!def) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, permisoDe(def, "exportar"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  // Campos: en el mismo formato que la importación (una fila por lote), para completarlo y volver a subirlo (FB-020)
  if (def.slug === "campos") {
    const filas = await exportarCamposLotes();
    await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "campos", despues: { filas: filas.length } });
    return new NextResponse(aCsv(COLUMNAS_EXPORTACION, filas), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="campos-y-lotes-${new Date().toISOString().slice(0, 10)}.csv"` } });
  }
  const url = new URL(req.url);
  const estado = (url.searchParams.get("estado") ?? "activos") as "activos" | "inactivos" | "todos";
  const { filas } = await listar(def, { q: url.searchParams.get("q") ?? undefined, estado, porPagina: 5000 });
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
