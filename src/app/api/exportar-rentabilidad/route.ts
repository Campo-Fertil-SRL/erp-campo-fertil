import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { aCsv } from "@/lib/csv";
import { analisisTransporte } from "@/lib/costos/rentabilidad";
import { periodoDe } from "@/lib/costos/periodo";

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "rentabilidad.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const p = periodoDe(sp);
  const t = await analisisTransporte(p.desde, p.hasta);
  const v = sp.vista ?? "camiones";
  const n = (x: { toString(): string } | null | undefined) => (x == null ? "" : x.toString());
  let csv: string;
  if (v === "camiones") {
    csv = aCsv(["Camión", "Viajes", "Km", "Ingresos", "Chofer", "Combustible", "Peajes", "Viáticos", "Otros gastos de viaje", "Mantenimiento", "Cubiertas", "Seguros e impuestos", "Otros", "Costo total", "Margen", "Costo/km", "Ingreso/km", "Días trabajando", "Días parado", "% productivo"],
      t.camiones.map((c) => [c.equipo.patente ?? c.equipo.interno, c.viajes, c.km, n(c.comp.ingresos), n(c.comp.chofer), n(c.comp.combustible), n(c.comp.peajes), n(c.comp.viaticos), n(c.comp.gastosViaje), n(c.comp.mantenimiento), n(c.comp.cubiertas), n(c.comp.segurosImpuestos), n(c.comp.otros), n(c.ind.costo), n(c.ind.margen), n(c.ind.costoKm), n(c.ind.ingresoKm), c.ind.diasTrabajando, c.ind.diasParado, c.ind.productivoPorc]));
  } else if (v === "viajes") {
    csv = aCsv(["Viaje", "Fecha", "Cliente", "Origen", "Destino", "Transporte", "Ingreso", "Costo directo", "Sueldo chofer", "Costos del camión", "Costo total", "Margen"],
      t.viajes.map((x) => [x.numero, x.v.fecha.toISOString().slice(0, 10), x.v.cliente.razonSocial, x.v.origen.nombre, x.v.destino.nombre, x.v.tipoTransporte, n(x.r.ingreso), n(x.r.costoTotal), n(x.sueldo), n(x.flota), n(x.costo), n(x.margen)]));
  } else {
    const filas = v === "choferes" ? t.choferes : v === "clientes" ? t.clientes : v === "circuitos" ? t.circuitos : t.fleteros;
    csv = aCsv(["Nombre", "Viajes", "Toneladas", "Ingresos", "Costo directo", "Costo total", "Margen"], filas.map((g) => [g.nombre, g.viajes, n(g.toneladas), n(g.ingreso), n(g.costoDirecto), n(g.costo), n(g.margen)]));
  }
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "rentabilidad", despues: { vista: v, desde: sp.desde, hasta: sp.hasta } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="rentabilidad-${v}-${p.desde.toISOString().slice(0, 10)}.csv"` } });
}
