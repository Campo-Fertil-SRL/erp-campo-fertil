import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { cuitsConArca } from "@/lib/arca/cartaPorte";
import { soloDigitos } from "@/lib/arca/config";
import { consultarCtg, ErrorArca } from "@/lib/arca/wscpe";

export const dynamic = "force-dynamic";

/** FB-467: el PDF de una carta de porte por su CTG (la que nos emiten), pedido a ARCA con alguna razón social conectada. */
export async function GET(_req: Request, { params }: { params: Promise<{ ctg: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "planta.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const ctg = soloDigitos((await params).ctg);
  if (!ctg) return NextResponse.json({ error: "Falta el CTG" }, { status: 400 });
  let ultimo = "Ninguna razón social está conectada con ARCA";
  for (const c of await cuitsConArca()) {
    try {
      const cpe = await consultarCtg(c.cuit, ctg);
      if (!cpe.pdf) return NextResponse.json({ error: "ARCA no mandó el PDF: probá de nuevo en un rato" }, { status: 502 });
      return new NextResponse(new Uint8Array(Buffer.from(cpe.pdf, "base64")), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="carta-porte-${ctg}.pdf"` } });
    } catch (e) {
      ultimo = (e as Error).message;
      if (!(e instanceof ErrorArca)) break;
    }
  }
  return NextResponse.json({ error: ultimo }, { status: 502 });
}
