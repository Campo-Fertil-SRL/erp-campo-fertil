import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { resultadosCampania } from "@/lib/agro/resultados";
import { aCsv } from "@/lib/csv";
import { auditar } from "@/lib/auditoria";

const n = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

export async function GET(req: Request) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "rendimientos.exportar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const campania = Number(sp.get("campania"));
  if (!campania) return NextResponse.json({ error: "Falta campaña" }, { status: 400 });
  const filas = await resultadosCampania(campania, { campoId: Number(sp.get("campo")) || undefined, cultivoId: Number(sp.get("cultivo")) || undefined });
  const csv = aCsv(
    ["Campaña", "Campo", "Lote", "Cultivo", "Ha sembradas", "Toneladas", "kg/ha", "Ingreso", "Insumos", "Labores", "Maquinaria", "Gastos", "Transporte", "Costo total", "Costo/ha", "Costo/t", "Margen", "Margen/ha"],
    filas.map((f) => [f.siembra.campania.nombre, f.siembra.lote.campo.nombre, f.siembra.lote.nombre, f.siembra.cultivo.nombre, n(f.siembra.superficieSembrada), n(f.toneladas), n(f.rendimiento.kgHa),
      n(f.resultado.ingreso), n(f.resultado.insumos), n(f.resultado.labores), n(f.resultado.maquinaria), n(f.resultado.gastos), n(f.resultado.transporte), n(f.resultado.costoTotal), n(f.resultado.costoHa), n(f.resultado.costoTn), n(f.resultado.margen), n(f.resultado.margenHa)]),
  );
  await auditar({ usuarioId: u.id, operacion: "EXPORTAR", modulo: "rendimientos", despues: { campania, registros: filas.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="rendimientos-${campania}.csv"` } });
}
