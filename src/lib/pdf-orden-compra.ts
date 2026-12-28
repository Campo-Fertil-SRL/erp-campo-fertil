import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import { prisma } from "./db";
import { fecha, importeEn, num } from "./formato";
import { infoEstadoOC, numeroOrden } from "./compras/calculos";
import { nombreCentro } from "./costos/centros";

/** PDF de la orden de compra para enviar al proveedor (valores guardados en la orden, nunca recalculados). */
export async function pdfOrdenCompra(id: number): Promise<Buffer> {
  const oc = await prisma.ordenCompra.findUniqueOrThrow({ where: { id }, include: { proveedor: true, deposito: true, equipo: true, campo: true, items: { include: { articulo: true }, orderBy: { id: "asc" } } } });
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Orden de compra ${numeroOrden(oc.numero)}` } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));
  const verde = "#2d4505", naranja = "#ff6600";
  const t = (v: string) => v.replace(/→/g, ">").replace(/−/g, "-").replace(/[“”]/g, '"');

  const logo = path.join(process.cwd(), "public", "marca", "logo.png");
  if (existsSync(logo)) doc.image(logo, 40, 34, { fit: [110, 60] });
  doc.fillColor(verde).font("Helvetica-Bold").fontSize(18).text("ORDEN DE COMPRA", 250, 40, { width: 305, align: "right" });
  doc.fillColor("#333").font("Helvetica").fontSize(11).text(`${numeroOrden(oc.numero)} · ${fecha(oc.fecha)}`, 250, doc.y, { width: 305, align: "right" });
  if (!["EMITIDA", "PARCIAL", "RECIBIDA"].includes(oc.estado)) doc.fillColor(naranja).fontSize(9).text(`${infoEstadoOC(oc.estado).nombre.toUpperCase()} - NO VÁLIDA COMO PEDIDO`, 250, doc.y, { width: 305, align: "right" });
  doc.moveTo(40, 100).lineTo(555, 100).strokeColor(naranja).lineWidth(1.5).stroke();

  doc.fillColor("#000").fontSize(10).font("Helvetica-Bold").text("Proveedor", 40, 112);
  doc.font("Helvetica").text(oc.proveedor ? t(`${oc.proveedor.razonSocial}${oc.proveedor.cuit ? ` · CUIT ${oc.proveedor.cuit}` : ""}`) : "—", 40);
  if (oc.proveedor?.direccion || oc.proveedor?.localidad) doc.text(t([oc.proveedor.direccion, oc.proveedor.localidad, oc.proveedor.provincia].filter(Boolean).join(", ")), 40);
  const y0 = 112;
  doc.font("Helvetica-Bold").text("Entregar en", 330, y0);
  doc.font("Helvetica").text(t(oc.deposito.nombre + (oc.deposito.ubicacion ? ` (${oc.deposito.ubicacion})` : "")), 330);
  doc.text(`Entrega prevista: ${fecha(oc.fechaEntrega)}`, 330).text(t(`Condición de pago: ${oc.condicionPago ?? "a convenir"}`), 330);
  doc.text(t(`Imputación: ${await nombreCentro(oc.centroCosto)}${oc.equipo ? ` · ${oc.equipo.patente ?? oc.equipo.interno}` : ""}${oc.campo ? ` · ${oc.campo.nombre}` : ""}`), 330);
  doc.moveDown(1.5);

  const col = [40, 270, 340, 420, 460, 555];
  const fila = (vals: string[], negrita = false) => {
    doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const anchos = vals.map((_, i) => col[i + 1] - col[i] - 4);
    const alto = Math.max(...vals.map((v, i) => doc.heightOfString(t(v), { width: anchos[i] })));
    if (doc.y + alto > 770) doc.addPage();
    const y = doc.y;
    vals.forEach((v, i) => doc.text(t(v), col[i], y, { width: anchos[i], align: i >= 1 ? "right" : "left" }));
    doc.y = y + alto + 4;
  };
  doc.x = 40;
  fila(["Artículo", "Cantidad", "Precio unit.", "IVA", "Subtotal"], true);
  doc.moveTo(40, doc.y - 2).lineTo(555, doc.y - 2).strokeColor("#ccc").lineWidth(0.5).stroke();
  for (const i of oc.items) fila([`${i.articulo.nombre}${i.detalle ? ` - ${i.detalle}` : ""}`, `${num(i.cantidad)} ${i.articulo.unidad.toLowerCase()}`, importeEn(i.precioUnitario, i.moneda), `${num(i.alicuotaIva)}%`, importeEn(i.subtotal, i.moneda)]);
  doc.moveDown(0.5);
  // FB-495: los renglones en pesos y en dólares se suman aparte
  const monedas = (["ARS", "USD"] as const).filter((m) => oc.items.some((i) => i.moneda === m));
  for (const m of monedas.length ? monedas : (["ARS"] as const)) {
    const [s, iv, tt] = m === "USD" ? [oc.subtotalUsd, oc.ivaUsd, oc.totalUsd] : [oc.subtotal, oc.iva, oc.total];
    for (const [txt, v, b] of [[`Subtotal${monedas.length > 1 ? (m === "USD" ? " US$" : " $") : ""}`, s, false], ["IVA", iv, false], [`TOTAL${monedas.length > 1 ? (m === "USD" ? " US$" : " $") : ""}`, tt, true]] as const) {
      const y = doc.y;
      doc.font(b ? "Helvetica-Bold" : "Helvetica").fontSize(b ? 12 : 10).text(txt, 380, y, { width: 80 });
      doc.text(importeEn(v, m), 460, y, { width: 95, align: "right" });
    }
    doc.moveDown(0.3);
  }
  if (oc.observaciones) doc.moveDown().font("Helvetica").fontSize(9).text(t(`Observaciones: ${oc.observaciones}`), 40, doc.y, { width: 515 });
  doc.moveDown(3).fontSize(9).font("Helvetica");
  const yf = doc.y;
  doc.text("______________________________", 330, yf).text("Firma autorizada", 330);
  doc.fontSize(7).fillColor("#888").text("Precios netos de IVA. Indicar el número de orden en el remito y en la factura.", 40, 790, { width: 515, align: "center" });
  doc.end();
  return fin;
}
