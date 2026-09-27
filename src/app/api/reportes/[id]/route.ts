import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { periodoDe } from "@/lib/costos/periodo";
import { fecha } from "@/lib/formato";
import { NOMBRES_FILTRO, faltantes, filtrosDe, reportePorId } from "@/lib/reportes/catalogo";
import { opcionesFiltros } from "@/lib/reportes/opciones";
import { reporteACsv, reporteAPdf } from "@/lib/reportes/salida";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const r = reportePorId((await params).id);
  if (!r) return NextResponse.json({ error: "Reporte inexistente" }, { status: 404 });
  if (!tienePermiso(u, "reportes.exportar") || !tienePermiso(u, r.permisos)) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const p = periodoDe(sp);
  const f = filtrosDe(sp, p);
  const falta = faltantes(r, f);
  if (falta.length) return NextResponse.json({ error: `Falta elegir: ${falta.map((k) => NOMBRES_FILTRO[k]).join(", ")}` }, { status: 400 });
  const res = await r.generar(f);
  const formato = sp.formato === "pdf" ? "pdf" : "csv";
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "reportes", despues: { reporte: r.id, formato, filtros: sp, filas: res.filas.length } });
  const archivo = `${r.id}-${new Date().toISOString().slice(0, 10)}.${formato}`;
  if (formato === "csv") return new NextResponse(reporteACsv(res), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${archivo}"` } });

  // Subtítulo del PDF: filtros aplicados con sus nombres (no ids)
  const opciones = await opcionesFiltros(r.filtros);
  const partes: string[] = [];
  if (r.filtros.includes("periodo")) partes.push(`Del ${fecha(p.desde)} al ${fecha(p.hasta)}`);
  for (const k of r.filtros) {
    if (k === "fecha") { partes.push(`Al ${fecha(f.fecha ?? new Date())}`); continue; }
    if (k === "periodo" || !f[k]) continue;
    partes.push(`${NOMBRES_FILTRO[k]}: ${k === "viaje" ? f[k] : opciones[k]?.find((o) => o.id === f[k])?.nombre ?? f[k]}`);
  }
  partes.push(`Generado el ${new Date().toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23" })} por ${u.nombre}`);
  const pdf = await reporteAPdf(r.nombre, partes.join(" · "), res);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${archivo}"` } });
}
