import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { cuitsConArca } from "@/lib/arca/cartaPorte";
import { ambienteArca, soloDigitos, type Ambiente } from "@/lib/arca/config";
import { tiposGrano } from "@/lib/arca/wscpe";
import { localidadesPorProvincia, localidadesProductor, plantas, provincias } from "@/lib/arca/wscpeEmision";

export const dynamic = "force-dynamic";

/** FB-465: tablas de ARCA para armar la carta de porte (?rep=CUIT de la razón social que consulta). */
export async function GET(req: Request, { params }: { params: Promise<{ consulta: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "planta.editar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const q = new URL(req.url).searchParams;
  const rep = soloDigitos(q.get("rep"));
  // FB-466: ?amb=homologacion para la carta de porte de prueba
  const amb: Ambiente = q.get("amb") === "homologacion" ? "homologacion" : ambienteArca();
  if (!(await cuitsConArca(amb)).some((c) => c.cuit === rep)) return NextResponse.json({ error: "Elegí una razón social conectada con ARCA" }, { status: 400 });
  try {
    const consulta = (await params).consulta;
    if (consulta === "provincias") return NextResponse.json(await provincias(rep, amb));
    if (consulta === "localidades") return NextResponse.json(await localidadesPorProvincia(rep, Number(q.get("provincia")), amb));
    if (consulta === "localidades-productor") return NextResponse.json(await localidadesProductor(rep, soloDigitos(q.get("cuit")), amb));
    if (consulta === "plantas") return NextResponse.json(await plantas(rep, soloDigitos(q.get("cuit")), amb));
    if (consulta === "granos") return NextResponse.json(Object.entries(await tiposGrano(rep, amb)).map(([codigo, descripcion]) => ({ codigo: Number(codigo), descripcion })));
    return NextResponse.json({ error: "Consulta inválida" }, { status: 404 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
