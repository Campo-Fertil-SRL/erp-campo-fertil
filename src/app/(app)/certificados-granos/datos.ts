// FB-469: lo que comparten las pantallas de certificados: quién certifica, los depositantes conocidos y los granos de ARCA.
import { prisma } from "@/lib/db";
import { soloDigitos } from "@/lib/arca/config";
import { depositarios } from "@/lib/arca/certificacion";
import { granosLpg } from "@/lib/arca/wslpg";
import { cosechaDe } from "@/lib/arca/prefillCpe";

export interface Filtro { rs: string; dep: string; grano: string; campania: string }

export async function datosFiltro(sp: Partial<Filtro>) {
  const deps = await depositarios();
  const rs = deps.find((d) => String(d.id) === sp.rs) ?? deps[0];
  const [clientes, granos] = await Promise.all([
    prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { razonSocial: true, cuit: true }, orderBy: { razonSocial: "asc" } }),
    rs ? granosLpg(rs.cuit).catch(() => [] as { codigo: string; descripcion: string }[]) : Promise.resolve([]),
  ]);
  const conocidos = clientes.map((c) => ({ cuit: soloDigitos(c.cuit), nombre: c.razonSocial })).filter((c) => c.cuit.length === 11);
  const f: Filtro = { rs: rs ? String(rs.id) : "", dep: soloDigitos(sp.dep ?? ""), grano: sp.grano ?? "", campania: /^\d{4}$/.test(sp.campania ?? "") ? sp.campania! : cosechaDe(null, new Date(), "") };
  return { deps, rs, conocidos, granos, f, listo: !!(rs?.listo && f.dep.length === 11 && Number(f.grano) && f.campania) };
}

export const nombreDe = (conocidos: { cuit: string; nombre: string }[], cuit: string | null | undefined) => (cuit ? conocidos.find((c) => c.cuit === cuit)?.nombre ?? cuit : "—");
