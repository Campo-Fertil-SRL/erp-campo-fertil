// PDF del estado de resultados de camiones (FB-156): la misma tabla de la pantalla (renglones, resultado, margen e
// indicadores), con el camión y el período elegidos; con «desglose», también la liquidación por chofer.
import { NextResponse } from "next/server";
import { Decimal } from "decimal.js";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { prisma } from "@/lib/db";
import { num, pesosEnteros } from "@/lib/formato";
import { LINEAS, resultadoCamiones } from "@/lib/costos/resultadoCamiones";
import { unidadesDeEquipos } from "@/lib/flota/choferCamion";
import { reporteAPdf } from "@/lib/reportes/salida";
import type { Celda, Columna } from "@/lib/reportes/catalogo";

const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMes = (m: string) => `${NOMBRE_MES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "rentabilidad.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const desde = sp.get("desde") ?? "", hasta = sp.get("hasta") ?? "";
  if (!/^\d{4}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}$/.test(hasta) || hasta < desde) return NextResponse.json({ error: "Período inválido" }, { status: 400 });
  const camionId = /^\d+$/.test(sp.get("camion") ?? "") ? Number(sp.get("camion")) : null;
  const r = await resultadoCamiones(desde, hasta, camionId);
  const meses = [...r.meses, { mes: "total", ...r.total }];
  const $ = (v: { toString(): string }) => pesosEnteros(v.toString());

  const columnas: Columna[] = [{ titulo: "Concepto" }, ...r.meses.map((m) => ({ titulo: etiquetaMes(m.mes), tipo: "pesos" as const })), { titulo: "Total", tipo: "pesos" }];
  const filas: Celda[][] = [];
  for (const [k, nombre] of LINEAS) {
    // FB-170: con «pct», debajo de cada gasto su % sobre la facturación del mes
    const conPct = (m: (typeof meses)[number], v: { toString(): string }) => (sp.get("pct") === "1" && k !== "facturacion" ? `${$(v)}\n${m.lineas.facturacion.gt(0) ? `${num(m.lineas.facturacion.isZero() ? "0" : new Decimal(v.toString()).div(m.lineas.facturacion).mul(100).toDecimalPlaces(1).toString())} %` : "-"}` : $(v));
    filas.push([k === "facturacion" ? nombre : `- ${nombre}`, ...meses.map((m) => conPct(m, m.lineas[k]))]);
    if (k === "liquidacionChoferes" && sp.get("desglose") === "1")
      for (const ch of r.choferes) filas.push([`     ${ch.nombre}`, ...meses.map((m) => { const x = m.choferes.get(ch.id); return x ? $(x.comision.add(x.sueldo).add(x.ajustes)) : "-"; })]);
  }
  filas.push(["RESULTADO", ...meses.map((m) => $(m.resultado))]);
  filas.push(["Margen sobre facturación", ...meses.map((m) => (m.lineas.facturacion.gt(0) ? `${num(m.resultado.div(m.lineas.facturacion).mul(100).toDecimalPlaces(1).toString())} %` : "-"))]);
  filas.push(["INDICADORES", ...meses.map(() => "")]);
  filas.push(["Viajes", ...meses.map((m) => String(m.viajes))]);
  filas.push(["Km recorridos (total del mes)", ...meses.map((m) => (m.km ? num(m.km) : "-"))]);
  filas.push(["Km cargados (viajes)", ...meses.map((m) => (m.kmCargados ? num(m.kmCargados) : "-"))]);
  filas.push(["% km cargados", ...meses.map((m) => (m.pctCargados ? `${num(m.pctCargados.toString())} %` : "-"))]);
  filas.push(["Litros de gasoil", ...meses.map((m) => (m.km ? num(m.litros.toString()) : "-"))]);
  filas.push(["Litros / km", ...meses.map((m) => (m.litrosKm ? num(m.litrosKm.toString()) : "-"))]);

  let camion = "Flota completa";
  if (camionId) {
    const eq = await prisma.equipo.findUnique({ where: { id: camionId }, select: { interno: true } });
    camion = `Camión ${eq?.interno ?? ""} · ${(await unidadesDeEquipos([camionId])).get(camionId) ?? ""}`;
  }
  const subtitulo = [camion, `De ${etiquetaMes(desde)} a ${etiquetaMes(hasta)}`, `Generado el ${new Date().toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23" })} por ${u.nombre}`].join(" · ");
  const pdf = await reporteAPdf("Estado de resultados de camiones", subtitulo, {
    columnas, filas,
    notas: ["Facturación: viajes con camión propio a clientes que no son Campo Fértil (sin movimientos internos). Mantenimientos (service) y Cubiertas incluyen los estimados por km, si hay. Los gastos de un acoplado van al tractor con el que viajó ese mes."],
  });
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "rentabilidad", despues: { reporte: "resultado-camiones", desde, hasta, camionId } });
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="resultado-camiones-${desde}-a-${hasta}.pdf"` } });
}
