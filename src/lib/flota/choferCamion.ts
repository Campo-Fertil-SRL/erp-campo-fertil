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

type Eq = { patente: string | null; interno: string } | null | undefined;
const dominio = (e: Eq) => (e ? e.patente ?? e.interno : null);
/** «Tractor + acoplado» por sus dominios (FB-146); sin acoplado, solo el tractor. */
export const nombreUnidad = (camion: Eq, acoplado?: Eq) => [dominio(camion), dominio(acoplado)].filter(Boolean).join(" + ") || "—";

/** Unidad de cada tractor o acoplado (FB-146): «AA174HC + AA174HB» si está en un equipo (unidad) activo; si no está
 *  asignado a ninguno, solo su propio dominio. */
export async function unidadesDeEquipos(ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const sel = { select: { patente: true, interno: true } } as const;
  const [equipos, unidades] = await Promise.all([
    prisma.equipo.findMany({ where: { id: { in: ids } }, select: { id: true, patente: true, interno: true } }),
    prisma.unidad.findMany({ where: { activo: true, OR: [{ camionId: { in: ids } }, { acopladoId: { in: ids } }] }, select: { camionId: true, acopladoId: true, camion: sel, acoplado: sel }, orderBy: { id: "asc" } }),
  ]);
  return new Map(equipos.map((e) => {
    const u = unidades.find((x) => x.camionId === e.id || x.acopladoId === e.id);
    return [e.id, u ? nombreUnidad(u.camion, u.acoplado) : nombreUnidad(e)];
  }));
}
export const unidadesDeCamiones = unidadesDeEquipos;
