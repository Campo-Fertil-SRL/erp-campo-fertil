import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pdfOrdenCompra } from "@/lib/pdf-orden-compra";
import { numeroOrden } from "@/lib/compras/calculos";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "compras.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = Number((await params).id);
  const oc = Number.isInteger(id) ? await prisma.ordenCompra.findUnique({ where: { id }, select: { numero: true } }) : null;
  if (!oc) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
  const pdf = await pdfOrdenCompra(id);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${numeroOrden(oc.numero)}.pdf"` } });
}
