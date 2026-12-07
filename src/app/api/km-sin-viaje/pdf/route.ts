import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { pdfKmSinViaje } from "@/lib/flota/pdfKmSinViaje";

/** FB-341: PDF de «Km del GPS sin viaje» con todos los camiones (o el elegido), con los filtros de la pantalla. */
export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "km_equipos.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const mes = (v: string | null) => (v && /^\d{4}-\d{2}$/.test(v) ? v : null);
  const hoy = new Date().toISOString().slice(0, 7);
  const desde = mes(sp.get("desde")) ?? hoy;
  const hasta = mes(sp.get("hasta")) && sp.get("hasta")! >= desde ? sp.get("hasta")! : desde > hoy ? desde : hoy;
  const camion = /^\d+$/.test(sp.get("camion") ?? "") ? Number(sp.get("camion")) : null;
  const pdf = await pdfKmSinViaje(desde, hasta, camion, sp.get("todos") !== "1");
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="km-sin-viaje-${desde}-a-${hasta}.pdf"` } });
}
