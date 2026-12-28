// FB-497: el mes de sueldos en Excel (para usarlo en otra cosa): empleado, recibo (neto), Plus y total.
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { crearXlsx, type ValorCelda } from "@/lib/xlsx";
import { detallePeriodo, plusTotal } from "@/lib/sueldos/sueldos";
import { etiquetaLiquidacion, periodoLargo } from "@/lib/sueldos/tipos";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "sueldos.ver") || !tienePermiso(u, "sueldos.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = Number((await params).id);
  const det = Number.isInteger(id) ? await detallePeriodo(id) : null;
  if (!det) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const n = (v: { toString(): string }) => Number(v.toString());
  const filas: ValorCelda[][] = det.filas.map((f) => {
    const recibo = n(f.l.neto), plus = n(plusTotal(f.l));
    return [f.l.empleado.legajo ?? "", f.l.empleado.nombre, recibo, plus, Math.round((recibo + plus) * 100) / 100];
  });
  const suma = (i: number) => Math.round(filas.reduce((s, f) => s + Number(f[i] ?? 0), 0) * 100) / 100;
  const etiqueta = etiquetaLiquidacion(det.per);
  const xlsx = crearXlsx([{
    nombre: etiqueta.slice(0, 31), titulos: true, anchos: [12, 40, 16, 16, 16],
    filas: [["Legajo", "Empleado", "Recibo", "Plus", "Total"], ...filas, ["", `Total (${filas.length})`, suma(2), suma(3), suma(4)], [], [`Sueldos ${etiqueta} · ${det.per.razonSocial.nombre} · ${periodoLargo(det.per.periodo)}`], ["Recibo = neto del contador; Plus = Plus del mes (con su ajuste); Total = recibo + Plus."]],
  }]);
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "sueldos", registroId: id, despues: { periodo: etiqueta, empleados: filas.length } });
  const archivo = `sueldos-${etiqueta}-${det.per.razonSocial.nombre}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-") + ".xlsx";
  return new NextResponse(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${archivo}"` } });
}
