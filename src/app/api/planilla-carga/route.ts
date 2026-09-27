import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { HOJAS_CARGA, planillaDeCarga } from "@/lib/planillaCarga";

/** Planilla de Excel para que la empresa complete los datos pendientes y después se importe (FB-023). */
export async function GET() {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const permisos = HOJAS_CARGA.map((h) => `${h.slug === "vehiculos" ? "camiones" : h.slug === "agronomos" ? "campos" : h.slug === "cuentas-tesoreria" ? "tesoreria" : h.slug === "reglas-comision-chofer" ? "reglas_comision_chofer" : h.slug === "documentos" ? "documentacion" : h.slug}.crear`);
  if (!tienePermiso(u, permisos)) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const xlsx = await planillaDeCarga();
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "importacion", despues: { planilla: "carga completa" } });
  return new NextResponse(new Uint8Array(xlsx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="planilla-de-carga-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
