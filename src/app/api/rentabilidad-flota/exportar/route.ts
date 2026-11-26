// Rentabilidad de flota (FB-161): exportación a Excel (.xlsx) o PDF de la vista y los filtros elegidos (las mismas
// tablas de la pantalla).
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { reporteAPdfSecciones } from "@/lib/reportes/salida";
import { estadoPorNivel } from "@/lib/rentabilidadFlota/agregados";
import { prisma } from "@/lib/db";
import { textoCelda } from "@/lib/reportes/celdas";
import type { ResultadoReporte } from "@/lib/reportes/catalogo";
import { datosConsulta, etiquetaMes, leerConsulta } from "@/lib/rentabilidadFlota/consulta";
import { tablaComparativo, tablaEstado, tablaEvolucion, TITULO_VISTA } from "@/lib/rentabilidadFlota/tablas";

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "rentabilidad_flota.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const c = await leerConsulta(sp);
  const d = await datosConsulta(c);
  const r: ResultadoReporte = c.vista === "estado" ? tablaEstado(c, d) : c.vista === "comparativo" ? tablaComparativo(c, d) : tablaEvolucion(c, d);
  const nivel = { camion: "por tractor", acoplado: "por acoplado", conjunto: "por conjunto", flota: "flota completa" }[c.nivel];
  const quien = (c.vista === "estado" || c.vista === "evolucion") && c.fila && c.nivel !== "flota" ? d.nombreFila(c.fila) : nivel;
  const titulo = `Rentabilidad de flota · ${TITULO_VISTA[c.vista]}`;
  const subtitulo = `${quien} · ${etiquetaMes(c.desde)} a ${etiquetaMes(c.hasta)}`;
  const nombre = `rentabilidad-flota-${c.vista}-${c.desde}-${c.hasta}`;
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "rentabilidad-flota", despues: { vista: c.vista, formato: sp.formato, desde: c.desde, hasta: c.hasta } });
  if (sp.formato === "pdf") {
    // FB-294: el estado de resultados total y, después, el mismo cuadro para cada camión (o acoplado / conjunto), una hoja
    // por cada uno. Si ya se eligió uno solo, solo ese.
    const secciones = [{ subtitulo, r }];
    if (c.vista === "estado" && !(c.fila && c.nivel !== "flota")) {
      const nivel = c.nivel === "flota" ? "camion" : c.nivel;
      const claves = estadoPorNivel(d.meses, nivel, d.cat, c.f).filas.map((x) => x.clave).sort((a, b) => d.nombreFila(a).localeCompare(d.nombreFila(b)));
      // Choferes que hicieron viajes con ese equipo en el rango de fechas del informe (para el encabezado de cada hoja)
      const [ay, am] = c.hasta.split("-").map(Number);
      const viajes = await prisma.viaje.findMany({
        where: { estado: { not: "CANCELADO" }, choferId: { not: null }, fecha: { gte: new Date(`${c.desde}-01T00:00:00Z`), lt: new Date(Date.UTC(ay, am, 1)) } },
        select: { camionId: true, acopladoId: true, chofer: { select: { apellido: true, nombre: true } } },
      });
      const choferes = (clave: string) => {
        const [t, a] = clave.includes("|") ? clave.split("|").map((x) => Number(x) || null) : nivel === "acoplado" ? [null, Number(clave)] : [Number(clave), null];
        const ns = viajes.filter((v) => (t === null || v.camionId === t) && (a === null || v.acopladoId === a) && (t !== null || a !== null)).map((v) => `${v.chofer!.apellido}, ${v.chofer!.nombre}`);
        return [...new Set(ns)].sort();
      };
      for (const clave of claves) {
        const ch = choferes(clave);
        secciones.push({ subtitulo: `${d.nombreFila(clave)} · Chofer${ch.length > 1 ? "es" : ""}: ${ch.length ? ch.join(", ") : "sin viajes en el período"} · ${etiquetaMes(c.desde)} a ${etiquetaMes(c.hasta)}`, r: tablaEstado({ ...c, nivel, fila: clave }, d) });
      }
    }
    const pdf = await reporteAPdfSecciones(titulo, secciones);
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombre}.pdf"` } });
  }
  // Excel: números como números (se pueden sumar); fechas como AAAA-MM-DD
  const celda = (v: ResultadoReporte["filas"][number][number]) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
  const filas = [r.columnas.map((x) => x.titulo), ...r.filas.map((f) => f.map(celda)), ...(r.totales ? [r.totales.map(celda)] : []), [], [titulo], [subtitulo], ...(r.notas ?? []).map((x) => [x])];
  // FB-294: el resultado operativo y el título de los indicadores, resaltados también en el Excel
  const destacar = new Set((r.estilos ?? []).flatMap((e, k) => (e === "resultado" || e === "bloque" ? [k + 1] : [])));
  const xlsx = crearXlsx([{ nombre: TITULO_VISTA[c.vista].slice(0, 31), filas, titulos: true, destacar, anchos: r.columnas.map((col, i) => Math.min(48, Math.max(10, col.titulo.length + 2, ...r.filas.slice(0, 200).map((f) => textoCelda(f[i], col).length + 2)))) }]);
  return new NextResponse(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${nombre}.xlsx"` } });
}
