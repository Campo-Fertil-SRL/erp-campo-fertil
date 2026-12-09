// FB-359: archivo de Cresium (pago en lotes) de un mes de sueldos: ?tipo=recibo | plus
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { detallePeriodo } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco, xlsxCresium, type TipoArchivoBanco } from "@/lib/sueldos/archivoBanco";
import { etiquetaPeriodo } from "@/lib/sueldos/tipos";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "sueldos.liquidar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const tipo = new URL(req.url).searchParams.get("tipo") as TipoArchivoBanco;
  if (tipo !== "recibo" && tipo !== "plus") return NextResponse.json({ error: "Tipo inválido" }, { status: 400 });
  const id = Number((await params).id);
  const det = Number.isInteger(id) ? await detallePeriodo(id) : null;
  if (!det) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const { renglones, sinCbu, total } = armarArchivoBanco(det.filas, det.per.periodo, tipo);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "sueldos", registroId: id, despues: { archivo: `cresium-${tipo}`, renglones: renglones.length, total: total.toString(), sinCbu } });
  const sigla = det.per.razonSocial.nombre.split(/\s+/).map((p) => p[0]).join("").toUpperCase().replace(/[^A-Z]/g, "");
  return new NextResponse(new Uint8Array(xlsxCresium(renglones)), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="cresium-${tipo}-${sigla}-${etiquetaPeriodo(det.per.periodo)}.xlsx"`,
  } });
}
