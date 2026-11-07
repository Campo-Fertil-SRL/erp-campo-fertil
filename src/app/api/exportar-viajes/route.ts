import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { aCsv } from "@/lib/csv";
import { auditar } from "@/lib/auditoria";
import { infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { fecha } from "@/lib/formato";
import { conIva, alicuotaFletero } from "@/lib/viajes/iva";
import { parametroNumero } from "@/lib/viajes/consultas";

const n = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "viajes.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const where: Record<string, unknown> = {};
  if (sp.get("estado") && sp.get("estado") !== "activos") where.estado = sp.get("estado");
  for (const [k, c] of [["unidad", "unidadId"], ["chofer", "choferId"], ["cliente", "clienteId"]] as const) if (sp.get(k)) where[c] = Number(sp.get(k));
  const q = sp.get("q")?.trim();
  if (q) where.OR = [...(/^\D*\d{1,9}$/.test(q) ? [{ numero: Number(q.replace(/\D/g, "")) }] : []), { cartaPorte: { contains: q, mode: "insensitive" } }];
  if (sp.get("desde") || sp.get("hasta")) where.fecha = { ...(sp.get("desde") ? { gte: new Date(`${sp.get("desde")}T00:00:00Z`) } : {}), ...(sp.get("hasta") ? { lte: new Date(`${sp.get("hasta")}T00:00:00Z`) } : {}) };
  const viajes = await prisma.viaje.findMany({ where, include: { cliente: true, origen: true, destino: true, producto: true, unidad: true, camion: true, acoplado: true, chofer: true, transportista: true, viajeIda: true, gastos: { where: { anulado: false } } }, orderBy: { numero: "asc" }, take: 10000 });
  const ivaFletes = await parametroNumero("IVA_FLETES", 21);
  const csv = aCsv(
    [
      "N°", "Fecha", "Estado", "CTG / N° de remito", "Cliente", "Origen", "Destino", "Producto", "Toneladas origen", "Toneladas destino", "Diferencia (t)",
      "Transporte", "Equipo", "Tractor", "Acoplado", "Chofer", "Fletero", "Km CTG/RTO", "Km reales",
      "Tarifa cliente", "Facturación neta (sin IVA)", "Facturación con IVA", "Tarifa fletero", "Importe fletero neto (sin IVA)", "Importe fletero con IVA", "Tarifa chofer", "Importe chofer (neto)", "Comisión chofer", "Gastos", "Retorno de",
      "Movimiento interno", "Ingreso en planta", "Se afora", "Toneladas de aforo", "Tarifa llena al chofer/fletero", "% de tarifa",
    ],
    viajes.map((v) => [
      numeroViaje(v.numero), fecha(v.fecha), infoEstado(v.estado).nombre, v.cartaPorte ?? "", v.cliente.razonSocial, v.origen.nombre, v.destino.nombre, v.producto?.nombre ?? "",
      n(v.toneladas), n(v.toneladasDestino), v.toneladas != null && v.toneladasDestino != null ? n((Number(v.toneladasDestino) - Number(v.toneladas)).toFixed(3)) : "",
      v.tipoTransporte === "CONTRATADO" ? "Tercero" : "Propio", v.unidad?.nombre ?? "", v.camion?.patente ?? v.camion?.interno ?? "", v.acoplado?.patente ?? v.acoplado?.interno ?? "",
      v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "", v.transportista?.razonSocial ?? "", v.kmCargados ?? "", v.kmReales ?? "",
      v.tarifaValor ? `${n(v.tarifaValor)} ${v.tarifaModalidad === "POR_VIAJE" ? "por viaje" : "por t"}` : "", n(v.importe), n(conIva(v.importe, ivaFletes).total.toString()),
      v.fleteroValor ? `${n(v.fleteroValor)} ${v.fleteroModalidad === "POR_VIAJE" ? "por viaje" : "por t"}` : "", n(v.fleteroImporte), n(conIva(v.fleteroImporte, alicuotaFletero(v.transportista?.condicionFiscal, ivaFletes)).total.toString()),
      v.tarifaChoferValor ? `${n(v.tarifaChoferValor)} ${v.tarifaChoferModalidad === "POR_VIAJE" ? "por viaje" : "por t"}` : v.comisionValor ? `${n(v.comisionValor)} ${{ TONELADA: "por t", FACTURACION: "%", VIAJE: "por viaje", KM: "por km" }[v.comisionBase ?? ""] ?? ""}` : "",
      v.tarifaChoferModalidad ? n(v.importeChofer) : "", n(v.comisionImporte),
      n(v.gastos.reduce((a, g) => a + Number(g.importe), 0)), v.viajeIda ? numeroViaje(v.viajeIda.numero) : "",
      v.movimientoInterno ? "Sí" : "No", v.vaAPlanta ? "Sí" : "No", v.aforo ? "Sí" : "No", v.aforo ? n(v.toneladasAforo) : "", v.tarifaLlena === true ? "Sí" : v.tarifaLlena === false ? "No" : "", v.tarifaLlena === false ? n(v.porcentajeTarifa) : "",
    ]),
  );
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "viajes", despues: { registros: viajes.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="viajes-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
