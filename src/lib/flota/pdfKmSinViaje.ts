// FB-341: «Km del GPS sin viaje» en un solo PDF con todos los camiones (una sección por camión: por mes y los días a
// revisar), con los mismos filtros de la pantalla.
import { existsSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { fecha, num } from "../formato";
import { kmSinViaje, KM_MINIMO_DIA } from "./kmSinViaje";
import { nombreUnidad } from "./choferCamion";

const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMes = (m: string) => `${NOMBRE_MES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const t = (v: string) => v.replace(/→/g, ">").replace(/−/g, "-");

export async function pdfKmSinViaje(desde: string, hasta: string, camionId: number | null, soloRevisar: boolean): Promise<Buffer> {
  const r = await kmSinViaje(desde, hasta, camionId);
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: "Km del GPS sin viaje" } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));
  const verde = "#2d4505", gris = "#666";
  const encabezado = () => {
    const logo = path.join(process.cwd(), "public", "marca", "logo.png");
    if (existsSync(logo)) doc.image(logo, 40, 30, { fit: [80, 50] });
    doc.fillColor(verde).font("Helvetica-Bold").fontSize(15).text("Km del GPS sin viaje", 140, 36, { width: 415, align: "right" });
    doc.fillColor("#333").font("Helvetica").fontSize(9).text(`${etiquetaMes(desde)} a ${etiquetaMes(hasta)}${soloRevisar ? " · días a revisar" : " · todos los días"}`, 140, doc.y, { width: 415, align: "right" });
    doc.y = 92;
  };
  // Tabla simple: columnas (x, ancho, alineación)
  const fila = (cols: { x: number; w: number; der?: boolean }[], vals: string[], negrita = false, color = "#000") => {
    doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(8.5).fillColor(color);
    const alto = Math.max(...vals.map((v, i) => doc.heightOfString(t(v), { width: cols[i].w })));
    if (doc.y + alto > 790) { doc.addPage(); encabezado(); }
    const y = doc.y;
    vals.forEach((v, i) => doc.text(t(v), cols[i].x, y, { width: cols[i].w, align: cols[i].der ? "right" : "left" }));
    doc.y = y + alto + 3;
  };
  const colMes = [{ x: 40, w: 70 }, { x: 112, w: 70, der: true }, { x: 186, w: 50, der: true }, { x: 240, w: 80, der: true }, { x: 324, w: 80, der: true }, { x: 408, w: 60, der: true }, { x: 472, w: 83 }];
  const colDia = [{ x: 40, w: 62 }, { x: 104, w: 60, der: true }, { x: 170, w: 210 }, { x: 384, w: 70, der: true }, { x: 460, w: 95 }];

  encabezado();
  const conDatos = r.camiones.filter((c) => r.meses.some((m) => m.camionId === c.id) || r.dias.some((d) => d.camionId === c.id));
  if (!conDatos.length) doc.font("Helvetica").fontSize(10).fillColor("#000").text("Sin km ni viajes en el período.", 40);
  conDatos.forEach((c, i) => {
    if (i > 0) { doc.addPage(); encabezado(); } // FB-351: una hoja por camión (si no entra, sigue en la siguiente)
    doc.font("Helvetica-Bold").fontSize(12).fillColor(verde).text(nombreUnidad(c), 40, doc.y);
    doc.moveDown(0.3);
    const meses = r.meses.filter((m) => m.camionId === c.id);
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#000").text("Por mes", 40); doc.moveDown(0.2);
    fila(colMes, ["Mes", "Km GPS", "Viajes", "Km de los viajes", "Km sin viaje", "% sin viaje", "Detalle por día"], true);
    for (const m of meses) {
      const pct = m.kmGps && m.diferencia !== null ? Math.round((m.diferencia / m.kmGps) * 1000) / 10 : null;
      fila(colMes, [etiquetaMes(m.mes), m.kmGps !== null ? num(m.kmGps) : "sin GPS", String(m.viajes), num(m.kmViajes), m.diferencia !== null ? num(m.diferencia) : "—", pct !== null ? `${num(pct)} %` : "—", m.conDetalle ? "Sí" : "No importado"]);
    }
    const tot = meses.reduce((a, m) => ({ gps: a.gps + (m.kmGps ?? 0), v: a.v + m.viajes, kv: a.kv + m.kmViajes, d: a.d + (m.diferencia ?? 0) }), { gps: 0, v: 0, kv: 0, d: 0 });
    const conGps = meses.some((m) => m.kmGps !== null);
    if (meses.length > 1) fila(colMes, ["Total", conGps ? num(tot.gps) : "—", String(tot.v), num(tot.kv), conGps ? num(tot.d) : "—", tot.gps ? `${num(Math.round((tot.d / tot.gps) * 1000) / 10)} %` : "—", ""], true);
    const dias = r.dias.filter((d) => d.camionId === c.id && (!soloRevisar || d.revisar));
    doc.moveDown(0.4);
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#000").text(soloRevisar ? `Días a revisar (${KM_MINIMO_DIA} km o más en el GPS y ningún viaje)` : "Por día", 40); doc.moveDown(0.2);
    if (!dias.length) { doc.font("Helvetica").fontSize(8.5).fillColor(gris).text(r.dias.some((d) => d.camionId === c.id) ? "Sin días para revisar." : "Sin detalle por día (falta importar el informe diario del GPS).", 40); return; }
    fila(colDia, ["Fecha", "Km GPS", "Viajes de ese día", "Km de los viajes", "Revisar"], true);
    for (const d of dias) {
      fila(colDia, [fecha(new Date(`${d.fecha}T00:00:00Z`)), num(d.kmGps), d.viajes.length ? d.viajes.map((v) => `${v.numero} ${v.recorrido}`).join("\n") : "—", d.viajes.length ? num(d.kmViajes) : "—",
        d.revisar === "sin_viaje" ? "Sin viaje" : d.revisar === "dia_anterior" ? "Sin viaje (hubo uno el día anterior)" : ""], false, d.revisar === "sin_viaje" ? "#9b1c1c" : "#000");
    }
  });
  doc.end();
  return fin;
}
