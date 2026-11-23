// FB-262: estado de resultados agrícola a Excel (.xlsx) o PDF, con la vista y los filtros de la pantalla.
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { reporteAPdf } from "@/lib/reportes/salida";
import { textoCelda } from "@/lib/reportes/celdas";
import type { ResultadoReporte } from "@/lib/reportes/catalogo";
import { razonesSociales, leerFiltroRs } from "@/lib/razonesSociales";
import { datosConsulta, leerConsulta } from "@/lib/agro/resultadoAgricolaConsulta";
import { tablaVista, tituloVista } from "@/lib/agro/resultadoAgricolaTablas";

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "campos.ver") || !tienePermiso(u, "campos.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  if (sp.linea?.startsWith("g:")) { sp.grupo = sp.linea.slice(2); delete sp.linea; }
  const rss = await razonesSociales();
  const c = await leerConsulta(sp, leerFiltroRs(sp.rs, rss.lista));
  if (c.vista === "config") c.vista = "consolidado";
  const d = await datosConsulta(c);
  const r: ResultadoReporte = tablaVista(c, d);
  const titulo = tituloVista(c);
  const filtros = [c.campoId ? d.opciones.campos.find(([v]) => v === String(c.campoId))?.[1] : null, c.cultivo, c.loteId ? d.opciones.lotes.find(([v]) => v === String(c.loteId))?.[1] : null].filter(Boolean).join(" · ");
  const subtitulo = `Campaña${c.ciclos.length > 1 ? "s" : ""} ${c.ciclos.join(", ")}${filtros ? ` · ${filtros}` : ""} · ${c.moneda === "USD" ? "en dólares" : "en pesos"}`;
  const nombre = `estado-resultados-agricola-${c.vista}-${c.ciclos.join("_").replace(/\//g, "-")}`;
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "resultado_agricola", despues: { vista: c.vista, formato: sp.formato, ciclos: c.ciclos } });
  if (sp.formato === "pdf") {
    const pdf = await reporteAPdf(titulo, subtitulo, r);
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombre}.pdf"` } });
  }
  const celda = (v: ResultadoReporte["filas"][number][number]) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
  const filas = [r.columnas.map((x) => x.titulo), ...r.filas.map((f) => f.map(celda)), [], [titulo], [subtitulo], ...(r.notas ?? []).map((x) => [x])];
  const xlsx = crearXlsx([{ nombre: "Estado de resultados", filas, titulos: true, anchos: r.columnas.map((col, i) => Math.min(60, Math.max(10, col.titulo.length + 2, ...r.filas.slice(0, 200).map((f) => textoCelda(f[i], col).length + 2)))) }]);
  return new NextResponse(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${nombre}.xlsx"` } });
}
