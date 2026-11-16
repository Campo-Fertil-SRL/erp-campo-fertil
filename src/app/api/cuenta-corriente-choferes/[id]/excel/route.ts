import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { xlsxCuentaCorriente } from "@/lib/choferes/excel";
import { auditar } from "@/lib/auditoria";

const aFecha = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);

/** FB-210: estado de la cuenta corriente del chofer en Excel (mismos filtros que el PDF). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "cuenta_corriente_choferes.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = Number((await params).id);
  const ch = Number.isInteger(id) ? await prisma.chofer.findUnique({ where: { id }, select: { id: true } }) : null;
  if (!ch) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const { xlsx, nombre } = await xlsxCuentaCorriente(id, aFecha(sp.get("desde")), aFecha(sp.get("hasta")), sp.get("mostrar") !== "todo");
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "cuenta_corriente_choferes", registroId: id, despues: { formato: "excel" } });
  return new NextResponse(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${nombre}.xlsx"` } });
}
