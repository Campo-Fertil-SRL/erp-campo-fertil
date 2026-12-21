// FB-359: archivo de Cresium (pago en lotes) de un mes de sueldos: ?tipo=recibo | plus
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { detallePeriodo } from "@/lib/sueldos/sueldos";
import { prisma } from "@/lib/db";
import { armarArchivoBanco, armarArchivoPago, importeArchivo, xlsxCresium, type TipoArchivoBanco } from "@/lib/sueldos/archivoBanco";
import { etiquetaLiquidacion } from "@/lib/sueldos/tipos";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "sueldos.liquidar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const tipo = new URL(req.url).searchParams.get("tipo") as TipoArchivoBanco;
  if (tipo !== "recibo" && tipo !== "plus") return NextResponse.json({ error: "Tipo inválido" }, { status: 400 });
  const id = Number((await params).id);
  const det = Number.isInteger(id) ? await detallePeriodo(id) : null;
  if (!det) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  // FB-419: ?pago=N: el archivo de ese pago (lo que se pagó sobre el recibo o el Plus); si no, lo que falta del mes
  const pagoId = Number(new URL(req.url).searchParams.get("pago")) || null;
  const pago = pagoId ? await prisma.pagoSueldo.findFirst({ where: { id: pagoId, anulado: false }, include: { items: { where: { sueldoEmpleado: { periodoId: id } }, include: { sueldoEmpleado: { include: { empleado: true } } } } } }) : null;
  if (pagoId && !pago) return NextResponse.json({ error: "Pago no encontrado o anulado" }, { status: 404 });
  // FB-420: ?l=…: solo los empleados (líneas del mes) elegidos para el archivo
  const elegidas = new Set(new URL(req.url).searchParams.getAll("l").map(Number).filter(Boolean));
  const va = (lineaId: number) => !elegidas.size || elegidas.has(lineaId);
  // FB-421: ?ch=…: choferes que van en el archivo del recibo junto con el pago (no se registran: van por su liquidación)
  const choferes = new Set(new URL(req.url).searchParams.getAll("ch").map(Number).filter(Boolean));
  const deChoferes = tipo === "recibo" ? det.filas.filter((f) => f.l.soloBanco && choferes.has(f.l.id)).map((f) => ({ importe: importeArchivo(f, "recibo"), concepto: "RECIBO", empleado: f.l.empleado })) : [];
  const { renglones, sinCbu, total } = pago
    ? armarArchivoPago([...pago.items.filter((i) => va(i.sueldoEmpleadoId)).map((i) => ({ importe: i.importe, concepto: i.concepto, empleado: i.sueldoEmpleado.empleado })), ...deChoferes], det.per, tipo)
    : armarArchivoBanco(det.filas.filter((f) => va(f.l.id)), det.per, tipo);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "sueldos", registroId: id, despues: { archivo: `cresium-${tipo}`, pago: pagoId, elegidos: elegidas.size || "todos", renglones: renglones.length, total: total.toString(), sinCbu } });
  const sigla = det.per.razonSocial.nombre.split(/\s+/).map((p) => p[0]).join("").toUpperCase().replace(/[^A-Z]/g, "");
  return new NextResponse(new Uint8Array(xlsxCresium(renglones)), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="cresium-${tipo}-${sigla}-${etiquetaLiquidacion(det.per).replace(" ", "-")}${pagoId ? `-pago${pagoId}` : "-pendiente"}.xlsx"`,
  } });
}
