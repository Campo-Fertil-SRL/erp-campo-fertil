import { NextResponse, type NextRequest } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { filasTurnos, viajesParaTurnos } from "@/lib/viajes/turnos";

/** FB-304: listado de turnos / cupos en Excel (con los mismos filtros de la pantalla). */
export async function GET(req: NextRequest) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "viajes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const vs = await viajesParaTurnos({ destino: sp.get("destino") ?? undefined, cliente: sp.get("cliente") ?? undefined, sinTurno: sp.get("sinTurno") ?? undefined, turnoDesde: sp.get("turnoDesde") ?? undefined, turnoHasta: sp.get("turnoHasta") ?? undefined });
  const xlsx = crearXlsx([{ nombre: "Turnos", filas: filasTurnos(vs), titulos: true, anchos: [12, 7, 18, 10, 11, 12, 28, 22, 22, 14, 16, 14, 14, 26, 12, 22] }]);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "viajes", despues: { listado: "turnos", viajes: vs.length } });
  return new NextResponse(new Uint8Array(xlsx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="turnos-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
