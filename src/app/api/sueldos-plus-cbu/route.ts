// FB-361: planilla modelo para cargar el Plus de un mes y los CBU (con lo que ya está cargado).
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { planillaPlusCbu } from "@/lib/sueldos/plusCbu";
import { etiquetaPeriodo, periodoValido } from "@/lib/sueldos/tipos";

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "sueldos.editar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const mes = new URL(req.url).searchParams.get("mes");
  if (!periodoValido(mes)) return NextResponse.json({ error: "Mes inválido" }, { status: 400 });
  return new NextResponse(new Uint8Array(await planillaPlusCbu(mes)), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="plus-${etiquetaPeriodo(mes)}-y-cbu.xlsx"`,
  } });
}
