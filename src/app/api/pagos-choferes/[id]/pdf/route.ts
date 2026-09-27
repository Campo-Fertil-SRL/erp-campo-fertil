import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pdfPagoChofer } from "@/lib/choferes/pdf";
import { numeroComprobante } from "@/lib/talonarios";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "pagos_choferes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = Number((await params).id);
  const x = Number.isInteger(id) ? await prisma.pagoChofer.findUnique({ where: { id } }) : null;
  if (!x) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const pdf = await pdfPagoChofer(id);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="orden-de-pago-${numeroComprobante("PAGO_CHOFER", x.numero)}.pdf"` } });
}
