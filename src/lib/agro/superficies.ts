// FB-043: corrección de campos importados con el total del campo repetido como superficie de cada lote
// (ej. El Rincón: 717 ha en cada uno de sus 7 lotes, que el ERP sumaba como 5.019 ha).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";

export interface CampoSospechoso {
  id: number; nombre: string; lotes: number; haPorLote: number; superficieCampo: number | null; usos: number;
  /** true cuando es seguro que es el error (el campo tiene justo ese número o la suma repetida); si no, se muestra para revisar */
  seguro: boolean;
}

/**
 * Campos con 2 o más lotes que tienen TODOS la misma superficie, y cuyo sembrado + ganado vigente no supera ese número:
 * casi seguro es el total del campo repetido en cada lote. Nunca se corrige solo: se muestra para confirmar.
 */
export async function camposConSuperficieRepetida(): Promise<CampoSospechoso[]> {
  const campos = await prisma.campo.findMany({
    where: { activo: true },
    include: { lotes: { where: { activo: true }, include: { siembras: { where: { activo: true, estado: { notIn: ["COSECHADA", "CERRADA"] } } }, usosGanaderos: { where: { activo: true, hasta: null } } } } },
    orderBy: { nombre: "asc" },
  });
  const r: CampoSospechoso[] = [];
  for (const c of campos) {
    if (c.lotes.length < 2 || c.lotes.some((l) => l.superficie === null)) continue;
    const v = Number(c.lotes[0].superficie);
    if (!(v > 0) || c.lotes.some((l) => Math.abs(Number(l.superficie) - v) >= 0.005)) continue;
    const usos = c.lotes.reduce((a, l) => a + l.siembras.reduce((b, s) => b + Number(s.superficieSembrada), 0) + l.usosGanaderos.reduce((b, u) => b + Number(u.hectareas), 0), 0);
    if (usos > v + 0.01 || (usos === 0 && c.lotes.length < 3)) continue;
    const sup = c.superficieTotal === null ? null : Number(c.superficieTotal);
    const seguro = sup === null || Math.abs(sup - v) < 0.01 || Math.abs(sup - v * c.lotes.length) < 0.01;
    r.push({ id: c.id, nombre: c.nombre, lotes: c.lotes.length, haPorLote: v, superficieCampo: sup, usos: Math.round(usos * 100) / 100, seguro });
  }
  return r;
}

/** Aplica la corrección: el número pasa a ser la superficie total del campo y la de cada lote queda para completar. Idempotente. */
export async function corregirSuperficieRepetida(campoIds: number[], usuarioId: number) {
  const candidatos = new Map((await camposConSuperficieRepetida()).map((c) => [c.id, c]));
  let corregidos = 0;
  await prisma.$transaction(async (tx) => {
    for (const id of campoIds) {
      const c = candidatos.get(id);
      if (!c) continue; // ya corregido o dejó de cumplir la condición: no se toca
      const lotes = await tx.lote.findMany({ where: { campoId: id, activo: true }, select: { id: true, nombre: true, superficie: true } });
      await tx.campo.update({ where: { id }, data: { superficieTotal: new Decimal(c.haPorLote).toString() } });
      await tx.lote.updateMany({ where: { id: { in: lotes.map((l) => l.id) } }, data: { superficie: null, revisar: true } });
      await auditar({ usuarioId, operacion: "CORREGIR_SUPERFICIE", modulo: "campos", registroId: id,
        antes: { superficieTotal: c.superficieCampo, lotes: lotes.map((l) => ({ lote: l.nombre, superficie: l.superficie?.toString() ?? null })) },
        despues: { superficieTotal: c.haPorLote, lotes: "superficie de cada lote para completar" } }, tx);
      corregidos++;
    }
  });
  return corregidos;
}
