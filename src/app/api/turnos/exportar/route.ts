import { NextResponse, type NextRequest } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx } from "@/lib/xlsx";
import { filasTurnos, rangoTurnos, viajesTurnos } from "@/lib/viajes/turnos";

/** FB-304/305: turnos del día (por origen y N° de turno) en Excel, con los mismos filtros de la pantalla. */
export async function GET(req: NextRequest) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "viajes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const g = (k: string) => sp.get(k) ?? undefined;
  const { desde, hasta } = rangoTurnos({ desde: g("desde"), hasta: g("hasta"), dia: g("dia") }, new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10));
  const vs = await viajesTurnos({ desde, hasta, destino: g("destino"), cliente: g("cliente"), campo: g("campo"), producto: g("producto") });
  const xlsx = crearXlsx([{ nombre: "Turnos", filas: filasTurnos(vs), titulos: true, anchos: [11, 24, 9, 7, 14, 10, 12, 10, 18, 11, 28, 24, 14, 12, 16, 14, 14, 26, 12, 22] }]);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "viajes", despues: { listado: "turnos", desde, hasta, viajes: vs.length } });
  return new NextResponse(new Uint8Array(xlsx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="turnos-${desde}${hasta !== desde ? `-al-${hasta}` : ""}.xlsx"`,
    },
  });
}
