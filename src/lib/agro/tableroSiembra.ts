// Tablero de siembra (FB-070): cómo está conformada la siembra de un ciclo (ej. 2026/2027): hectáreas y % de cada
// cultivo, y en qué campos y lotes está sembrado cada uno. Se toma la superficie sembrada de las siembras activas.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { cicloActual } from "./importarCampos";

/** Ciclo de una campaña: el campo «ciclo» o, si no está, el «2026/2027» de su nombre. */
export const cicloDe = (c: { ciclo: string | null; nombre: string }) => c.ciclo ?? /\d{4}\/\d{4}/.exec(c.nombre)?.[0] ?? null;

export interface LoteSembrado { siembraId: number; lote: string; ha: number; estado: string }
export interface CampoSembrado { campoId: number; campo: string; ha: number; pctDelCultivo: number; lotes: LoteSembrado[] }
export interface CultivoSembrado { cultivoId: number; cultivo: string; ha: number; pct: number; campos: CampoSembrado[] }
export interface TableroSiembra { ciclo: string | null; ciclos: string[]; totalHa: number; cantidadCampos: number; cantidadLotes: number; cultivos: CultivoSembrado[] }

const r2 = (d: Decimal) => Number(d.toDecimalPlaces(2));

export async function tableroSiembra(cicloPedido?: string | null): Promise<TableroSiembra> {
  const campanias = await prisma.campania.findMany({ where: { siembras: { some: { activo: true } } }, select: { id: true, ciclo: true, nombre: true } });
  const ciclos = [...new Set(campanias.map(cicloDe).filter((x): x is string => !!x))].sort().reverse();
  const actual = cicloActual();
  const ciclo = cicloPedido && ciclos.includes(cicloPedido) ? cicloPedido : ciclos.includes(actual) ? actual : ciclos[0] ?? null;
  const ids = campanias.filter((c) => cicloDe(c) === ciclo).map((c) => c.id);
  const siembras = ids.length
    ? await prisma.siembra.findMany({ where: { activo: true, campaniaId: { in: ids } }, include: { cultivo: true, lote: { include: { campo: true } } } })
    : [];

  const total = siembras.reduce((a, s) => a.add(s.superficieSembrada.toString()), new Decimal(0));
  const porCultivo = new Map<number, typeof siembras>();
  for (const s of siembras) porCultivo.set(s.cultivoId, [...(porCultivo.get(s.cultivoId) ?? []), s]);

  const cultivos: CultivoSembrado[] = [...porCultivo.values()].map((lista) => {
    const ha = lista.reduce((a, s) => a.add(s.superficieSembrada.toString()), new Decimal(0));
    const porCampo = new Map<number, typeof lista>();
    for (const s of lista) porCampo.set(s.lote.campoId, [...(porCampo.get(s.lote.campoId) ?? []), s]);
    const campos = [...porCampo.values()].map((ss) => {
      const haCampo = ss.reduce((a, s) => a.add(s.superficieSembrada.toString()), new Decimal(0));
      return {
        campoId: ss[0].lote.campoId, campo: ss[0].lote.campo.nombre, ha: r2(haCampo), pctDelCultivo: ha.gt(0) ? r2(haCampo.div(ha).mul(100)) : 0,
        lotes: ss.map((s) => ({ siembraId: s.id, lote: s.lote.nombre, ha: r2(new Decimal(s.superficieSembrada.toString())), estado: s.estado }))
          .sort((a, b) => a.lote.localeCompare(b.lote, "es", { numeric: true })),
      };
    }).sort((a, b) => b.ha - a.ha || a.campo.localeCompare(b.campo, "es"));
    return { cultivoId: lista[0].cultivoId, cultivo: lista[0].cultivo.nombre, ha: r2(ha), pct: total.gt(0) ? r2(ha.div(total).mul(100)) : 0, campos };
  }).sort((a, b) => b.ha - a.ha || a.cultivo.localeCompare(b.cultivo, "es"));

  return {
    ciclo, ciclos, totalHa: r2(total),
    cantidadCampos: new Set(siembras.map((s) => s.lote.campoId)).size,
    cantidadLotes: new Set(siembras.map((s) => s.loteId)).size,
    cultivos,
  };
}
