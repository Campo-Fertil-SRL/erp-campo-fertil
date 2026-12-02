// FB-307: «Descargar todo para análisis»: un solo Excel con una hoja por tema (las que el usuario puede ver).
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { armarAnalisis, leerParams } from "@/lib/reportes/analisis";

export const maxDuration = 300;

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "reportes.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const p = leerParams(Object.fromEntries(new URL(req.url).searchParams));
  const hojas = await armarAnalisis(u, p);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "reportes", despues: { reporte: "analisis-completo", ...p, hojas: hojas.length } });
  return new NextResponse(new Uint8Array(crearXlsx(hojas)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="analisis-empresa-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
