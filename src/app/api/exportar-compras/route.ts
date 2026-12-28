import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { auditar } from "@/lib/auditoria";
import { aCsv } from "@/lib/csv";
import { infoEstadoOC, numeroOrden } from "@/lib/compras/calculos";

/** Una fila por artículo de cada orden (con lo pedido y lo recibido). */
export async function GET() {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "compras.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const ordenes = await prisma.ordenCompra.findMany({ include: { proveedor: true, deposito: true, items: { include: { articulo: true }, orderBy: { id: "asc" } } }, orderBy: { numero: "asc" } });
  const centros = new Map((await prisma.centroCosto.findMany()).map((c) => [c.codigo, c.nombre]));
  const f = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const csv = aCsv(
    ["Orden", "Fecha", "Estado", "Proveedor", "CUIT", "Depósito", "Centro de costo", "Artículo", "Cantidad", "Recibido", "Moneda", "Precio unitario", "IVA %", "Subtotal", "Total orden $", "Total orden US$"],
    ordenes.flatMap((o) => o.items.map((i) => [
      numeroOrden(o.numero), f(o.fecha), infoEstadoOC(o.estado).nombre, o.proveedor?.razonSocial ?? "", o.proveedor?.cuit ?? "", o.deposito.nombre, centros.get(o.centroCosto ?? "") ?? o.centroCosto ?? "",
      i.articulo.nombre, i.cantidad.toString(), i.cantidadRecibida.toString(), i.moneda, i.precioUnitario.toString(), i.alicuotaIva.toString(), i.subtotal.toString(), o.total.toString(), o.totalUsd.toString(),
    ])),
  );
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "compras", despues: { ordenes: ordenes.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="compras-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
