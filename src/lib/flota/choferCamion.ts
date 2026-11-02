import { prisma } from "@/lib/db";

type ChoferMin = { numero: number; apellido: string; nombre: string };
export const nombreChofer = (c: ChoferMin) => `${c.numero} - ${c.apellido}, ${c.nombre}`;

/** Chofer de cada camión (FB-133): el de su equipo (unidad) activo o, si no tiene, el chofer habitual del camión. */
export async function choferesDeCamiones(ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const sel = { select: { numero: true, apellido: true, nombre: true } } as const;
  const [unidades, camiones] = await Promise.all([
    prisma.unidad.findMany({ where: { activo: true, camionId: { in: ids }, choferId: { not: null } }, select: { camionId: true, chofer: sel }, orderBy: { id: "asc" } }),
    prisma.equipo.findMany({ where: { id: { in: ids }, choferHabitualId: { not: null } }, select: { id: true, choferHabitual: sel } }),
  ]);
  const r = new Map<number, string>();
  for (const u of unidades) if (u.chofer && !r.has(u.camionId)) r.set(u.camionId, nombreChofer(u.chofer));
  for (const c of camiones) if (c.choferHabitual && !r.has(c.id)) r.set(c.id, nombreChofer(c.choferHabitual));
  return r;
}
