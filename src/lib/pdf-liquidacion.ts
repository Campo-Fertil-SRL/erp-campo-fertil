import { existsSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { prisma } from "./db";
import { fecha, num, pesos } from "./formato";
import { infoLiquidacion, numeroLiquidacion } from "./liquidaciones";
import { BASES_COMISION, toneladasDescarga } from "./viajes/calculos";

const BASE: Record<string, string> = { FACTURACION: "%", PORCENTAJE_TARIFA: "%", TONELADA: "$/t", KM: "$/km", VIAJE: "$/viaje" };

/** Genera el PDF de una liquidación (con los valores guardados en la liquidación, nunca recalculados). */
export async function pdfLiquidacion(id: number): Promise<Buffer> {
  const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id }, include: { chofer: true, items: { orderBy: [{ tipo: "asc" }, { fecha: "asc" }, { id: "asc" }] } } });
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Liquidación ${numeroLiquidacion(l.numero)}` } });
  const partes: Buffer[] = [];
  doc.on("data", (c: Buffer) => partes.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(partes))));

  const verde = "#2d4505";
  // Encabezado con el logo (FB-064), igual que el resto de los comprobantes de choferes
  const logo = path.join(process.cwd(), "public", "marca", "logo.png");
  if (existsSync(logo)) doc.image(logo, 40, 34, { fit: [100, 62] });
  doc.fillColor(verde).font("Helvetica-Bold").fontSize(16).text("Liquidación de chofer", 170, 42, { width: 385, align: "right" });
  doc.fillColor("#333").font("Helvetica").fontSize(11).text(`${numeroLiquidacion(l.numero)} · ${infoLiquidacion(l.estado).nombre}`, 170, doc.y, { width: 385, align: "right" });
  doc.y = 110;
  doc.fontSize(10).fillColor("#000");
  doc.text(`Chofer: ${l.chofer.apellido}, ${l.chofer.nombre}   DNI ${l.chofer.dni}${l.chofer.cuil ? `   CUIL ${l.chofer.cuil}` : ""}`, 40);
  doc.text(`Período: ${fecha(l.desde)} al ${fecha(l.hasta)}${l.fechaPago ? `   Pagada el ${fecha(l.fechaPago)}${l.medioPago ? ` (${l.medioPago})` : ""}` : ""}`, 40);
  doc.moveDown();

  // Las fuentes estándar del PDF no tienen "→" ni "−": se reemplazan por equivalentes.
  const t = (v: string) => v.replace(/→/g, ">").replace(/−/g, "-").replace(/[“”]/g, '"');
  // Columnas: Fecha | Recorrido | Toneladas | Monto neto | Base | Comisión (anchas para importes de millones)
  // FB-218: con la columna Rto / CTG
  const col = [40, 92, 236, 306, 346, 396, 460, 502]; // FB-318: con t descarga / aforo
  const fila = (vals: string[], negrita = false) => {
    doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
    const anchos = vals.map((_, i) => (col[i + 1] ?? 555) - col[i] - 4);
    const alto = Math.max(...vals.map((v, i) => doc.heightOfString(t(v), { width: anchos[i] })));
    if (doc.y + alto > 770) doc.addPage();
    const y = doc.y;
    vals.forEach((v, i) => doc.text(t(v), col[i], y, { width: anchos[i], align: i >= 3 ? "right" : "left" }));
    doc.y = y + alto + 3;
  };
  const viajes = l.items.filter((i) => i.tipo === "VIAJE");
  doc.font("Helvetica-Bold").fontSize(11).fillColor(verde).text("Viajes", 40).fillColor("#000").moveDown(0.3);
  // Sin el número de viaje ni el cliente (FB-064): solo origen y destino; el monto del chofer es neto (sin IVA).
  // El detalle guardado es «V-00071 · Origen → Destino · Cliente»: se toma solo el tramo del recorrido.
  const sinNumero = (d: string) => d.replace(/^V-\d+\s*·\s*/, "");
  const recorrido = (d: string) => d.split(" · ").find((p) => p.includes("→")) ?? sinNumero(d);
  const ctg = new Map((await prisma.viaje.findMany({ where: { id: { in: viajes.map((i) => i.viajeId).filter((x): x is number => !!x) } }, select: { id: true, cartaPorte: true, aforo: true, toneladasAforo: true, toneladasDestino: true } })).map((v) => [v.id, v]));
  const desc = (viajeId: number | null) => { const v = viajeId ? ctg.get(viajeId) : null; const d = v ? toneladasDescarga(v) : null; return d?.t ? `${num(d.t)}${d.aforo ? " (af.)" : ""}` : "—"; };
  fila(["Fecha", "Origen > Destino", "Rto / CTG", "t carga", "t descarga", "Monto neto", "Base", "Comisión"], true);
  for (const i of viajes) fila([fecha(i.fecha), recorrido(i.descripcion), (i.viajeId && ctg.get(i.viajeId)?.cartaPorte) || "—", num(i.toneladas), desc(i.viajeId), pesos(i.facturacion), i.base ? `${num(i.valor)} ${BASE[i.base] ?? ""}`.trim() : "—", pesos(i.importe)]);
  fila(["", `${l.cantidadViajes} viajes`, "", num(l.toneladas), "", pesos(l.facturacion), "", pesos(l.comision)], true);
  // FB-065: adelantos, adicionales y descuentos van en la cuenta corriente y se detallan en la orden de pago.
  // Acá solo sueldo fijo y viáticos de los viajes (y lo que tenga una liquidación vieja, si no es cero).
  const otros = l.items.filter((i) => i.tipo !== "VIAJE" && Number(i.importe) !== 0);
  if (otros.length) {
    doc.moveDown().font("Helvetica-Bold").fontSize(11).fillColor(verde).text("Sueldo fijo y viáticos", 40).fillColor("#000").moveDown(0.3);
    const NOMBRE: Record<string, string> = { SUELDO: "Sueldo", VIATICO: "Viático", ADICIONAL: "Adicional", DESCUENTO: "Descuento", ADELANTO: "Adelanto" };
    for (const i of otros) fila([fecha(i.fecha), `${NOMBRE[i.tipo] ?? i.tipo}: ${sinNumero(i.descripcion.replace(/^(Adelanto|Viático):\s*/, ""))}`, "", "", "", "", "", pesos(i.importe)]);
  }
  doc.moveDown();
  const resumen: [string, unknown][] = [
    ...(Number(l.sueldo) > 0 ? [["Sueldo fijo", l.sueldo] as [string, unknown]] : []),
    [Number(l.sueldo) > 0 ? "+ Comisión por viajes" : "Comisión por viajes", l.comision],
    ...([["+ Viáticos", l.viaticos], ["+ Adicionales", l.adicionales], ["- Descuentos", l.descuentos], ["- Adelantos", l.adelantos]] as [string, unknown][]).filter(([, v]) => Number(v) !== 0),
  ];
  if (doc.y > 650) doc.addPage();
  for (const [texto, v] of resumen) {
    const y = doc.y;
    doc.font("Helvetica").fontSize(10).text(texto, 330, y, { width: 120 });
    doc.text(pesos(v), 450, y, { width: 105, align: "right" });
  }
  const yt = doc.y + 4;
  doc.font("Helvetica-Bold").fontSize(12).text("TOTAL", 330, yt, { width: 120 });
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
