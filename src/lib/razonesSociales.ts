// FB-179: razones sociales. Un solo sistema; los contratos de los campos, sus pagos y los gastos agrícolas se imputan
// a una u otra. Vacío (null) = la predeterminada (Campo Fértil SRL).
import { prisma } from "./db";

export interface RazonSocialDTO { id: number; nombre: string; predeterminada: boolean }

export async function razonesSociales(): Promise<{ lista: RazonSocialDTO[]; predeterminada: number | null }> {
  const lista = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }], select: { id: true, nombre: true, predeterminada: true } });
  return { lista, predeterminada: lista.find((r) => r.predeterminada)?.id ?? lista[0]?.id ?? null };
}

/** Razón social efectiva (la cargada o, si está vacía, la predeterminada). */
export const rsEfectiva = (id: number | null | undefined, predeterminada: number | null) => id ?? predeterminada;

/** Razón social de cada parte del contrato del campo: la ganadera, si no tiene una propia, es la misma que la agrícola. */
export function rsDeCampo(c: { razonSocialId?: number | null; razonSocialGanaderoId?: number | null }, predeterminada: number | null) {
  const agricola = rsEfectiva(c.razonSocialId, predeterminada);
  return { agricola, ganadero: c.razonSocialGanaderoId ?? agricola };
}

/** Lee el filtro «rs» de la URL (id de una razón social activa) o null = todas. */
export function leerFiltroRs(v: string | undefined, lista: RazonSocialDTO[]): number | null {
  const n = v && /^\d+$/.test(v) ? Number(v) : null;
  return n !== null && lista.some((r) => r.id === n) ? n : null;
}
