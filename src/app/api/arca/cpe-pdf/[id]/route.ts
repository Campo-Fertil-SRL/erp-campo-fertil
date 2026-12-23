import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { consultarCtg } from "@/lib/arca/wscpe";

/** FB-465: el PDF de una carta de porte emitida desde el ERP (se lo pide a ARCA en el momento). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "planta.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const p = await prisma.cartaPorteEmitida.findUnique({ where: { id: Number((await params).id) } });
  if (!p?.ctg) return NextResponse.json({ error: "Esa carta de porte no tiene CTG" }, { status: 404 });
  try {
    const c = await consultarCtg(p.cuitSolicitante, p.ctg, p.ambiente === "homologacion" ? "homologacion" : "produccion");
    if (!c.pdf) return NextResponse.json({ error: "ARCA no mandó el PDF: probá de nuevo en un rato" }, { status: 502 });
    return new NextResponse(new Uint8Array(Buffer.from(c.pdf, "base64")), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="carta-porte-${p.ctg}.pdf"` } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
