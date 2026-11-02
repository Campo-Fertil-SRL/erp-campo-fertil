import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pdfCuentaCorriente } from "@/lib/choferes/pdf";
import { auditar } from "@/lib/auditoria";

const aFecha = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "cuenta_corriente_choferes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = Number((await params).id);
  const ch = Number.isInteger(id) ? await prisma.chofer.findUnique({ where: { id } }) : null;
  if (!ch) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const pdf = await pdfCuentaCorriente(id, aFecha(sp.get("desde")), aFecha(sp.get("hasta")), sp.get("mostrar") !== "todo");
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "cuenta_corriente_choferes", registroId: id });
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="cuenta-corriente-${ch.apellido.replace(/[^A-Za-z0-9]+/g, "-")}.pdf"` } });
}
