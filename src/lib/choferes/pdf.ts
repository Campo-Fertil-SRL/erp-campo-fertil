// PDF de los comprobantes de choferes (FB-030): orden de pago, adelanto, ajuste y extracto de cuenta corriente.
import PDFDocument from "pdfkit";
import { Decimal } from "decimal.js";
import path from "node:path";
import { existsSync } from "node:fs";
import { prisma } from "../db";
import { fecha, pesos } from "../formato";
import { numeroComprobante } from "../talonarios";
import { extractoChofer, pendientesDePago, renglonALiquidar, renglonesDePago, soloPendiente } from "./cuentaCorriente";

const VERDE = "#2d4505";
// Las fuentes estándar del PDF no tienen algunos signos: se reemplazan.
const t = (v: string) => v.replace(/→/g, ">").replace(/−/g, "-").replace(/[“”]/g, '"');

function nuevoDoc(titulo: string) {
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: titulo } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));
  return { doc, fin };
}

/** Encabezado con logo, título, número y (si corresponde) la marca ANULADO. */
function encabezado(doc: PDFKit.PDFDocument, titulo: string, numero: string, anulado = false) {
  const logo = path.join(process.cwd(), "public", "marca", "logo.png");
  if (existsSync(logo)) doc.image(logo, 40, 34, { fit: [100, 62] });
  doc.fillColor(VERDE).font("Helvetica-Bold").fontSize(16).text(t(titulo), 170, 42, { width: 385, align: "right" });
  doc.fillColor("#333").font("Helvetica").fontSize(12).text(numero, 170, doc.y, { width: 385, align: "right" });
  if (anulado) doc.fillColor("#b91c1c").font("Helvetica-Bold").fontSize(14).text("ANULADO", 170, doc.y + 2, { width: 385, align: "right" });
  doc.fillColor("#000").font("Helvetica").fontSize(10);
  doc.y = 110;
}

function firmas(doc: PDFKit.PDFDocument, izquierda: string, derecha: string) {
  if (doc.y > 700) doc.addPage();
  doc.moveDown(4).fontSize(9).font("Helvetica");
  const y = doc.y;
  doc.text("______________________________", 60, y).text(izquierda, 60);
  doc.text("______________________________", 330, y).text(derecha, 330);
}

function fila(doc: PDFKit.PDFDocument, col: number[], vals: string[], negrita = false, derechaDesde = 2) {
  doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(9);
  const anchos = vals.map((_, i) => (col[i + 1] ?? 555) - col[i] - 4);
  const alto = Math.max(...vals.map((v, i) => doc.heightOfString(t(v), { width: anchos[i] })));
  if (doc.y + alto > 770) doc.addPage();
  const y = doc.y;
  vals.forEach((v, i) => doc.text(t(v), col[i], y, { width: anchos[i], align: i >= derechaDesde ? "right" : "left" }));
  doc.y = y + alto + 4;
}

export async function pdfPagoChofer(id: number): Promise<Buffer> {
  const p = await prisma.pagoChofer.findUniqueOrThrow({ where: { id }, include: { chofer: true, items: { orderBy: { id: "asc" } }, medios: { include: { cuenta: true }, orderBy: { id: "asc" } } } });
  const cuenta = p.cuentaId ? await prisma.cuentaTesoreria.findUnique({ where: { id: p.cuentaId } }) : null;
  const numero = numeroComprobante("PAGO_CHOFER", p.numero);
  const { doc, fin } = nuevoDoc(`Orden de pago ${numero}`);
  encabezado(doc, "Orden de pago a chofer", numero, p.anulado);
  doc.text(t(`Chofer: ${p.chofer.apellido}, ${p.chofer.nombre}   DNI ${p.chofer.dni}${p.chofer.cuil ? `   CUIL ${p.chofer.cuil}` : ""}`), 40);
  doc.text(t(`Fecha: ${fecha(p.fecha)}   Medio: ${p.medio}${cuenta ? `   Desde: ${cuenta.nombre}` : ""}`), 40);
  // Varios medios (FB-111): el detalle de cada uno
  if (p.medios.length > 1) for (const m of p.medios) doc.text(t(`   · ${m.medio}${m.referencia ? ` N° ${m.referencia}` : ""}: ${pesos(m.importe)}${m.cuenta ? ` (desde ${m.cuenta.nombre})` : ""}`), 40);
  // Descripción del pago (FB-072): lo cargado al pagar, arriba y bien visible
  if (p.observaciones) doc.font("Helvetica-Bold").text(t(`Descripción: ${p.observaciones}`), 40).font("Helvetica");
  doc.moveDown();
  // FB-072: sin la columna «Concepto»; fecha de cada comprobante + detalle
  const col = [40, 105, 450];
  fila(doc, col, ["Fecha", "Detalle", "Importe"], true);
  for (const i of await renglonesDePago(p.items)) fila(doc, col, [i.fecha ? fecha(i.fecha) : "", i.detalle, pesos(i.importe)]);
  doc.moveDown(0.5);
  fila(doc, col, ["", "TOTAL PAGADO", pesos(p.total)], true);
  if (p.anulado && p.motivoAnulacion) doc.moveDown().fillColor("#b91c1c").text(t(`Anulada: ${p.motivoAnulacion}`), 40).fillColor("#000");
  firmas(doc, "Recibí conforme (chofer)", "Firma autorizada");
  doc.end();
  return fin;
}

export async function pdfAdelanto(id: number): Promise<Buffer> {
  const a = await prisma.adelantoChofer.findUniqueOrThrow({ where: { id }, include: { chofer: true } });
  const numero = numeroComprobante("ADELANTO", a.numero);
  const { doc, fin } = nuevoDoc(`Adelanto ${numero}`);
  encabezado(doc, "Adelanto a chofer", numero, a.anulado);
  doc.text(t(`Chofer: ${a.chofer.apellido}, ${a.chofer.nombre}   DNI ${a.chofer.dni}`), 40);
  doc.text(t(`Fecha: ${fecha(a.fecha)}${a.medio ? `   Medio: ${a.medio}` : ""}`), 40).moveDown();
  doc.font("Helvetica-Bold").fontSize(12).text(t(`Importe: ${pesos(a.importe)}`), 40);
  doc.font("Helvetica").fontSize(10).text(t(`Concepto: ${a.concepto}`), 40).moveDown();
  doc.fontSize(9).fillColor("#555").text("Se descuenta de la cuenta corriente del chofer.", 40).fillColor("#000");
  firmas(doc, "Recibí conforme (chofer)", "Firma autorizada");
  doc.end();
  return fin;
}

export async function pdfAjuste(id: number): Promise<Buffer> {
  const a = await prisma.ajusteChofer.findUniqueOrThrow({ where: { id }, include: { chofer: true } });
  const numero = numeroComprobante("AJUSTE_CHOFER", a.numero);
  const { doc, fin } = nuevoDoc(`Ajuste ${numero}`);
  encabezado(doc, `Ajuste ${a.tipo === "A_FAVOR" ? "a favor" : "en contra"} del chofer`, numero, a.anulado);
  doc.text(t(`Chofer: ${a.chofer.apellido}, ${a.chofer.nombre}   DNI ${a.chofer.dni}`), 40);
  doc.text(t(`Fecha: ${fecha(a.fecha)}`), 40).moveDown();
  doc.font("Helvetica-Bold").fontSize(12).text(t(`Importe: ${a.tipo === "A_FAVOR" ? "" : "- "}${pesos(a.importe)}`), 40);
  doc.font("Helvetica").fontSize(10).text(t(`Concepto: ${a.concepto}`), 40);
  if (a.anulado && a.motivoAnulacion) doc.moveDown().fillColor("#b91c1c").text(t(`Anulado: ${a.motivoAnulacion}`), 40).fillColor("#000");
  firmas(doc, "Chofer", "Firma autorizada");
  doc.end();
  return fin;
}

export async function pdfCuentaCorriente(choferId: number, desde?: Date | null, hasta?: Date | null, pendiente = false): Promise<Buffer> {
  const chofer = await prisma.chofer.findUniqueOrThrow({ where: { id: choferId } });
  const e = await extractoChofer(choferId, desde, hasta);
  if (pendiente) e.movimientos = soloPendiente(e.movimientos, await pendientesDePago(choferId)); // FB-136
  const { doc, fin } = nuevoDoc(`Cuenta corriente ${chofer.apellido}`);
  encabezado(doc, "Cuenta corriente de chofer", t(`${chofer.numero} - ${chofer.apellido}, ${chofer.nombre}`));
  doc.text(t(`Período: ${desde ? fecha(desde) : "desde el inicio"} al ${hasta ? fecha(hasta) : "hoy"}${pendiente ? " · solo lo pendiente de pago" : ""}`), 40).moveDown();
  // El tipo va en su columna; el detalle es solo lo cargado como concepto (FB-071)
  const TIPO_MOV: Record<string, string> = { LIQUIDACION: "Liquidación", AJUSTE_FAVOR: "Ajuste a favor", AJUSTE_CONTRA: "Ajuste en contra", ADELANTO: "Adelanto", PAGO: "Pago" };
  const col = [40, 90, 168, 236, 390, 475];
  fila(doc, col, ["Fecha", "Tipo", "Comprobante", "Detalle", "Importe", "Saldo"], true, 4);
  if (desde && !pendiente) fila(doc, col, ["", "", "", "Saldo anterior", "", pesos(e.saldoAnterior)], false, 4);
  for (const m of e.movimientos) fila(doc, col, [fecha(m.fecha), TIPO_MOV[m.tipo] ?? m.tipo, m.comprobante, m.descripcion, pesos(m.importe), pesos(m.saldo)], false, 4);
  // FB-353: lo que falta liquidar, con la fecha de hoy (informativo)
  const al = await renglonALiquidar(choferId, e.movimientos.at(-1)?.saldo ?? (pendiente ? new Decimal(0) : e.saldoAnterior), hasta);
  if (al) fila(doc, col, [fecha(al.fecha), "A liquidar", "—", al.descripcion, pesos(al.importe), pesos(al.saldo)], false, 4);
  doc.moveDown(0.5);
  if (pendiente) fila(doc, col, ["", "", "", "Total pendiente", "", pesos(e.movimientos.at(-1)?.saldo ?? 0)], true, 4);
  fila(doc, col, ["", "", "", `Saldo ${e.saldo.gte(0) ? "a favor del chofer" : "en contra del chofer"}`, "", pesos(e.saldo)], true, 4);
  doc.end();
  return fin;
}
