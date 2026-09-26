import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pdfLiquidacion } from "@/lib/pdf-liquidacion";
import { numeroLiquidacion } from "@/lib/liquidaciones";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const id = Number((await params).id);
  const l = Number.isInteger(id) ? await prisma.liquidacion.findUnique({ where: { id }, include: { chofer: true } }) : null;
  if (!l) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
  // Administración con permiso, o el propio chofer (solo liquidaciones aprobadas o pagadas)
  const esPropia = tienePermiso(u, "chofer_app.ver") && l.chofer.usuarioId === u.id && ["APROBADA", "PAGADA"].includes(l.estado);
  if (!tienePermiso(u, "liquidaciones.ver") && !esPropia) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const pdf = await pdfLiquidacion(id);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="liquidacion-${numeroLiquidacion(l.numero)}.pdf"` } });
}
