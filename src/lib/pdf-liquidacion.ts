import PDFDocument from "pdfkit";
import { prisma } from "./db";
import { fecha, num, pesos } from "./formato";
import { infoLiquidacion, numeroLiquidacion } from "./liquidaciones";
import { BASES_COMISION } from "./viajes/calculos";

const BASE: Record<string, string> = { FACTURACION: "%", TONELADA: "$/t", KM: "$/km", VIAJE: "$/viaje" };

/** Genera el PDF de una liquidación (con los valores guardados en la liquidación, nunca recalculados). */
export async function pdfLiquidacion(id: number): Promise<Buffer> {
  const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id }, include: { chofer: true, items: { orderBy: [{ tipo: "asc" }, { fecha: "asc" }, { id: "asc" }] } } });
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Liquidación ${numeroLiquidacion(l.numero)}` } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));

  const verde = "#2f7536";
  doc.fillColor(verde).fontSize(16).font("Helvetica-Bold").text("Liquidación de chofer", { continued: true }).fillColor("#333").fontSize(11).font("Helvetica").text(`   ${numeroLiquidacion(l.numero)} · ${infoLiquidacion(l.estado).nombre}`);
  doc.moveDown(0.5).fontSize(10).fillColor("#000");
  doc.text(`Chofer: ${l.chofer.apellido}, ${l.chofer.nombre}   DNI ${l.chofer.dni}${l.chofer.cuil ? `   CUIL ${l.chofer.cuil}` : ""}`);
  doc.text(`Período: ${fecha(l.desde)} al ${fecha(l.hasta)}${l.fechaPago ? `   Pagada el ${fecha(l.fechaPago)}${l.medioPago ? ` (${l.medioPago})` : ""}` : ""}`);
  doc.moveDown();

  // Las fuentes estándar del PDF no tienen "→" ni "−": se reemplazan por equivalentes.
  const t = (v: string) => v.replace(/→/g, ">").replace(/−/g, "-").replace(/[“”]/g, '"');
  const col = [40, 95, 330, 380, 450, 495];
  const fila = (vals: string[], negrita = false) => {
    doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
    const anchos = vals.map((_, i) => (col[i + 1] ?? 555) - col[i] - 4);
    const alto = Math.max(...vals.map((v, i) => doc.heightOfString(t(v), { width: anchos[i] })));
    if (doc.y + alto > 770) doc.addPage();
    const y = doc.y;
    vals.forEach((v, i) => doc.text(t(v), col[i], y, { width: anchos[i], align: i >= 2 ? "right" : "left" }));
    doc.y = y + alto + 3;
  };
  const viajes = l.items.filter((i) => i.tipo === "VIAJE");
  doc.font("Helvetica-Bold").fontSize(11).fillColor(verde).text("Viajes", 40).fillColor("#000").moveDown(0.3);
  fila(["Fecha", "Viaje", "Toneladas", "Fact. neta s/IVA", "Base", "Comisión"], true);
  for (const i of viajes) fila([fecha(i.fecha), i.descripcion, num(i.toneladas), pesos(i.facturacion), i.base ? `${num(i.valor)} ${BASE[i.base] ?? ""}` : "—", pesos(i.importe)]);
  fila(["", `${l.cantidadViajes} viajes`, num(l.toneladas), pesos(l.facturacion), "", pesos(l.comision)], true);
  const otros = l.items.filter((i) => i.tipo !== "VIAJE");
  if (otros.length) {
    doc.moveDown().font("Helvetica-Bold").fontSize(11).fillColor(verde).text("Sueldo, viáticos, adicionales, descuentos y adelantos", 40).fillColor("#000").moveDown(0.3);
    const NOMBRE: Record<string, string> = { SUELDO: "Sueldo", VIATICO: "Viático", ADICIONAL: "Adicional", DESCUENTO: "Descuento", ADELANTO: "Adelanto" };
    for (const i of otros) fila([fecha(i.fecha), `${NOMBRE[i.tipo] ?? i.tipo}: ${i.descripcion.replace(/^(Adelanto|Viático):\s*/, "")}`, "", "", "", pesos(i.importe)]);
  }
  doc.moveDown();
  const resumen: [string, unknown][] = [...(Number(l.sueldo) > 0 ? [["Sueldo fijo", l.sueldo] as [string, unknown]] : []), [Number(l.sueldo) > 0 ? "+ Comisión por viajes" : "Comisión por viajes", l.comision], ["+ Viáticos", l.viaticos], ["+ Adicionales", l.adicionales], ["- Descuentos", l.descuentos], ["- Adelantos", l.adelantos]];
  if (doc.y > 650) doc.addPage();
  for (const [texto, v] of resumen) {
    const y = doc.y;
    doc.font("Helvetica").fontSize(10).text(texto, 330, y, { width: 120 });
    doc.text(pesos(v), 450, y, { width: 105, align: "right" });
  }
  const yt = doc.y + 4;
  doc.font("Helvetica-Bold").fontSize(12).text("TOTAL A PAGAR", 330, yt, { width: 120 });
  doc.text(pesos(l.total), 450, yt, { width: 105, align: "right" });
  if (l.observaciones) doc.moveDown().font("Helvetica").fontSize(9).text(`Observaciones: ${l.observaciones}`, 40);
  doc.moveDown(3).fontSize(9).font("Helvetica");
  const yFirma = doc.y;
  doc.text("______________________________", 60, yFirma).text("Firma del chofer", 60);
  doc.text("______________________________", 330, yFirma).text("Firma autorizada", 330);
  doc.moveDown(2).fontSize(7).fillColor("#888").text(`Bases: ${BASES_COMISION.map((b) => b.etiqueta).join(" · ")}. Valores congelados al liquidar.`, 40, doc.y, { width: 515 });
  doc.end();
  return fin;
}
