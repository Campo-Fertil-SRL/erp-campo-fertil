import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { prisma } from "@/lib/db";
import { aCsv } from "@/lib/csv";
import { nombreOperacion, whereAuditoria } from "@/lib/auditoria-consulta";

const MAX = 50000;

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "auditoria.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const filas = await prisma.auditoria.findMany({ where: whereAuditoria(sp), include: { usuario: { select: { nombre: true, email: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: MAX });
  const csv = aCsv(["Fecha", "Usuario", "Email", "Operación", "Módulo", "Registro", "Antes", "Después"],
    filas.map((f) => [f.fecha.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23" }), f.usuario?.nombre ?? "", f.usuario?.email ?? "", nombreOperacion(f.operacion), f.modulo, f.registroId ?? "", f.antes ? JSON.stringify(f.antes) : "", f.despues ? JSON.stringify(f.despues) : ""]));
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "auditoria", despues: { filtros: sp, filas: filas.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="auditoria-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
