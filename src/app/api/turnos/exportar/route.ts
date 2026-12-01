import { NextResponse, type NextRequest } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { diaValido, filasTurnos, viajesDelDia } from "@/lib/viajes/turnos";

/** FB-304/305: turnos del día (por origen y N° de turno) en Excel, con los mismos filtros de la pantalla. */
export async function GET(req: NextRequest) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "viajes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const dia = diaValido(sp.get("dia")) ?? new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const vs = await viajesDelDia(dia, { destino: sp.get("destino") ?? undefined, cliente: sp.get("cliente") ?? undefined });
  const xlsx = crearXlsx([{ nombre: "Turnos", filas: filasTurnos(vs), titulos: true, anchos: [11, 24, 9, 7, 14, 10, 11, 28, 24, 14, 16, 14, 14, 26, 12, 22] }]);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "viajes", despues: { listado: "turnos", dia, viajes: vs.length } });
  return new NextResponse(new Uint8Array(xlsx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="turnos-${dia}.xlsx"`,
    },
  });
}
