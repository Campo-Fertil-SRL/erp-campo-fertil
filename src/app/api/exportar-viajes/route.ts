import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { aCsv } from "@/lib/csv";
import { auditar } from "@/lib/auditoria";
import { infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { fecha } from "@/lib/formato";

const n = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "viajes.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const where: Record<string, unknown> = {};
  if (sp.get("estado") && sp.get("estado") !== "activos") where.estado = sp.get("estado");
  for (const [k, c] of [["camion", "camionId"], ["chofer", "choferId"], ["cliente", "clienteId"]] as const) if (sp.get(k)) where[c] = Number(sp.get(k));
  if (sp.get("desde") || sp.get("hasta")) where.fecha = { ...(sp.get("desde") ? { gte: new Date(`${sp.get("desde")}T00:00:00Z`) } : {}), ...(sp.get("hasta") ? { lte: new Date(`${sp.get("hasta")}T00:00:00Z`) } : {}) };
  const viajes = await prisma.viaje.findMany({ where, include: { cliente: true, origen: true, destino: true, producto: true, camion: true, acoplado: true, chofer: true, gastos: { where: { anulado: false } } }, orderBy: { numero: "asc" }, take: 10000 });
  const csv = aCsv(
    ["N°", "Fecha", "Estado", "Cliente", "Origen", "Destino", "Producto", "Toneladas", "Camión", "Acoplado", "Chofer", "Km estimados", "Km reales", "Km cargados", "Km vacíos", "Tarifa modalidad", "Tarifa valor", "Importe", "% comisión", "Comisión", "Gastos", "Retorno"],
    viajes.map((v) => [
      numeroViaje(v.numero), fecha(v.fecha), infoEstado(v.estado).nombre, v.cliente.razonSocial, v.origen.nombre, v.destino.nombre, v.producto?.nombre ?? "", n(v.toneladas),
      v.camion?.interno ?? "", v.acoplado?.interno ?? "", v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "", n(v.kmEstimados), n(v.kmReales), n(v.kmCargados), n(v.kmVacios),
      v.tarifaModalidad ?? (v.importeManual ? "MANUAL" : ""), n(v.tarifaValor), n(v.importe), n(v.comisionPorcentaje), n(v.comisionImporte),
      n(v.gastos.reduce((a, g) => a + Number(g.importe), 0)), v.retornoEstado,
    ]),
  );
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "viajes", despues: { registros: viajes.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="viajes-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
