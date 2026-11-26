// Salida de los reportes: texto para pantalla/PDF, CSV para Excel y PDF apaisado genérico.
import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import { aCsv } from "../csv";
import { fecha, num, pesos, tn } from "../formato";
import type { Celda, Columna, ResultadoReporte } from "./catalogo";

import { esNumerica, textoCelda } from "./celdas";
export { esNumerica, textoCelda };

/** CSV (Excel en español): números con coma decimal y sin separador de miles; fechas AAAA-MM-DD. */
export function reporteACsv(r: ResultadoReporte): string {
  const valor = (v: Celda) => (v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(v).replace(".", ",") : v.replace(/\n/g, " · "));
  const filas = r.filas.map((f) => f.map(valor));
  if (r.totales) filas.push(r.totales.map(valor));
  return aCsv(r.columnas.map((c) => c.titulo), filas);
}

/** PDF apaisado con encabezado de la empresa, filtros aplicados, tabla (con cortes de página) y totales. */
export async function reporteAPdf(titulo: string, subtitulo: string, r: ResultadoReporte): Promise<Buffer> {
  return reporteAPdfSecciones(titulo, [{ subtitulo, r }]);
}

/** FB-294: varias tablas en un mismo PDF (ej. la flota y después cada camión), cada una desde una hoja nueva. */
export async function reporteAPdfSecciones(titulo: string, secciones: { subtitulo: string; r: ResultadoReporte }[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, bufferPages: true, info: { Title: titulo } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));
  secciones.forEach(({ subtitulo, r }, n) => { if (n > 0) doc.addPage(); dibujarTabla(doc, titulo, subtitulo, r); });
  const t = (v: string) => v.replace(/→/g, ">").replace(/[−–—]/g, "-").replace(/[“”]/g, '"').replace(/·/g, "-");
  // Pie con número de página
  const H = doc.page.height, izq = 30, ancho = doc.page.width - 60;
  const rango = doc.bufferedPageRange();
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    doc.page.margins.bottom = 0; // el pie va debajo del margen: sin esto pdfkit agregaría una hoja
    doc.font("Helvetica").fontSize(7).fillColor("#888").text(`Campo Fértil - ${t(titulo)} - página ${i + 1} de ${rango.count}`, izq, H - 22, { width: ancho, align: "center", lineBreak: false });
  }
  doc.end();
  return fin;
}

function dibujarTabla(doc: PDFKit.PDFDocument, titulo: string, subtitulo: string, r: ResultadoReporte) {
  const verde = "#2d4505", naranja = "#ff6600";
  // Helvetica (WinAnsi) no tiene algunos signos: se reemplazan por equivalentes.
  const t = (v: string) => v.replace(/→/g, ">").replace(/[−–—]/g, "-").replace(/[“”]/g, '"').replace(/·/g, "-");
  const W = doc.page.width, H = doc.page.height, izq = 30, der = W - 30, ancho = der - izq;

  const encabezado = () => {
    const logo = path.join(process.cwd(), "public", "marca", "logo.png");
    if (existsSync(logo)) doc.image(logo, izq, 22, { fit: [80, 40] });
    doc.fillColor(verde).font("Helvetica-Bold").fontSize(14).text(t(titulo), izq + 100, 26, { width: ancho - 100, align: "right" });
    doc.fillColor("#444").font("Helvetica").fontSize(8.5).text(t(subtitulo), izq + 100, doc.y + 2, { width: ancho - 100, align: "right" });
    doc.moveTo(izq, 66).lineTo(der, 66).strokeColor(naranja).lineWidth(1.2).stroke();
    doc.y = 74;
  };

  // Anchos: proporcionales al contenido (con mínimo y máximo) y ajustados al ancho de la hoja.
  const fs = r.columnas.length > 12 ? 6.5 : r.columnas.length > 9 ? 7.5 : 8.5;
  doc.font("Helvetica").fontSize(fs);
  const todas = [...r.filas, ...(r.totales ? [r.totales] : [])];
  const pesosCol = r.columnas.map((c, i) => {
    const largo = Math.max(doc.widthOfString(t(c.titulo)) * 0.7, ...todas.slice(0, 300).map((f) => doc.widthOfString(t(textoCelda(f[i], c)))));
    return Math.min(Math.max(largo + 6, 30), 190);
  });
  const total = pesosCol.reduce((a, b) => a + b, 0);
  const anchos = pesosCol.map((p) => (p / total) * ancho);
  const xs = anchos.reduce<number[]>((a, w, i) => [...a, a[i] + w], [izq]);

  // Filas con un segundo renglón (ej. el chofer debajo del dominio, FB-142): más aire arriba y abajo, y una línea fina
  // entre una y otra para separar bien cada equipo
  const aire = r.filas.some((f) => f.some((v) => typeof v === "string" && v.includes("\n"))) ? 6 : 0;
  const fila = (vals: string[], opts: { negrita?: boolean; fondo?: string; titulo?: boolean } = {}) => {
    doc.font(opts.negrita ? "Helvetica-Bold" : "Helvetica").fontSize(fs);
    const pad = opts.titulo ? 0 : aire;
    const alto = Math.max(...vals.map((v, i) => doc.heightOfString(v, { width: anchos[i] - 4 }))) + 3 + pad * 2;
    if (doc.y + alto > H - 36) { doc.addPage(); encabezado(); filaTitulos(); doc.font(opts.negrita ? "Helvetica-Bold" : "Helvetica").fontSize(fs); }
    const y = doc.y;
    if (opts.fondo) doc.rect(izq, y - 1, ancho, alto).fill(opts.fondo);
    doc.fillColor("#111");
    vals.forEach((v, i) => doc.text(v, xs[i] + 2, y + 1 + pad, { width: anchos[i] - 4, align: esNumerica(r.columnas[i]) ? "right" : "left", lineBreak: true }));
    if (pad) doc.moveTo(izq, y + alto - 1).lineTo(izq + ancho, y + alto - 1).lineWidth(0.4).strokeColor("#d9d9d9").stroke();
    doc.y = y + alto;
  };
  const filaTitulos = () => fila(r.columnas.map((c) => t(c.titulo)), { negrita: true, fondo: "#e7f1dd", titulo: true });

  encabezado();
  filaTitulos();
  if (!r.filas.length) doc.font("Helvetica").fontSize(9).fillColor("#666").text("Sin datos para los filtros elegidos.", izq, doc.y + 6);
  r.filas.forEach((f, k) => {
    const est = r.estilos?.[k] ?? null; // FB-294
    const vals = f.map((v, i) => t(textoCelda(v, r.columnas[i])));
    if (est === "bloque") { doc.y += 6; fila(vals, { negrita: true, fondo: "#c9dfb3" }); return; }
    if (est === "resultado") {
      doc.moveTo(izq, doc.y - 1).lineTo(der, doc.y - 1).strokeColor(verde).lineWidth(1).stroke();
      fila(vals, { negrita: true, fondo: "#dcebc9" });
      return;
    }
    fila(vals, { negrita: est === "seccion" || est === "total", fondo: est === "total" ? "#eef3e8" : k % 2 ? "#f7f7f7" : undefined });
  });
  if (r.totales) fila(r.totales.map((v, i) => (v === null ? "" : t(textoCelda(v, r.columnas[i])))), { negrita: true, fondo: "#e7f1dd" });
  if (r.notas?.length) doc.moveDown(0.6).font("Helvetica").fontSize(7.5).fillColor("#555").text(t(r.notas.join("  ")), izq, doc.y, { width: ancho });

}
