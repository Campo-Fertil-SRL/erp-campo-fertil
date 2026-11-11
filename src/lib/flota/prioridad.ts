// FB-172: prioridad de carga de las unidades (tractor + acoplado). 1 = la primera en cargar; sin prioridad, al final.
// · Cuando a la unidad se le carga un viaje (pasa a «En viaje» / «Cargado») pierde la prioridad y las demás suben.
// · Cuando vuelve a quedar «Disponible» (terminó la descarga o salió del taller) va sola al final de la fila.
// Las prioridades siempre quedan correlativas (1, 2, 3…).
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";

/** Vuelve a numerar 1..n respetando el orden actual (las que no tienen prioridad no cuentan). */
export async function renumerar(tx: Tx) {
  const us = await tx.unidad.findMany({ where: { activo: true, prioridadCarga: { not: null } }, orderBy: [{ prioridadCarga: "asc" }, { id: "asc" }], select: { id: true, prioridadCarga: true } });
  for (const [i, u] of us.entries()) if (u.prioridadCarga !== i + 1) await tx.unidad.update({ where: { id: u.id }, data: { prioridadCarga: i + 1 } });
  // Unidades dadas de baja no conservan prioridad
  await tx.unidad.updateMany({ where: { activo: false, prioridadCarga: { not: null } }, data: { prioridadCarga: null } });
}

/** Al cambiar el estado del tractor: con viaje cargado pierde la prioridad; al quedar Disponible va al final. */
export async function prioridadPorEstado(tx: Tx, camionId: number, estado: string) {
  const u = await tx.unidad.findFirst({ where: { camionId, activo: true }, select: { id: true, prioridadCarga: true } });
  if (!u) return;
  if ((estado === "En viaje" || estado === "Cargado") && u.prioridadCarga !== null) {
    await tx.unidad.update({ where: { id: u.id }, data: { prioridadCarga: null } });
    await renumerar(tx);
  } else if (estado === "Disponible" && u.prioridadCarga === null) {
    const max = await tx.unidad.aggregate({ where: { activo: true }, _max: { prioridadCarga: true } });
    await tx.unidad.update({ where: { id: u.id }, data: { prioridadCarga: (max._max.prioridadCarga ?? 0) + 1 } });
  }
}

/** Guarda las prioridades elegidas en la pantalla (vacío = sin prioridad) y las deja correlativas. Empates: queda
 *  primero la que se acaba de cambiar (la que el usuario puso en ese lugar). Auditado. */
export async function guardarPrioridades(cambios: { unidadId: number; prioridad: number | null }[], usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const antes = await tx.unidad.findMany({ where: { activo: true }, select: { id: true, prioridadCarga: true } });
    const nueva = new Map(antes.map((u) => [u.id, u.prioridadCarga]));
    for (const c of cambios) if (nueva.has(c.unidadId)) nueva.set(c.unidadId, c.prioridad);
    const previa = new Map(antes.map((u) => [u.id, u.prioridadCarga]));
    const movida = (id: number) => (previa.get(id) !== nueva.get(id) ? 0 : 1);
    const orden = [...nueva].filter(([, p]) => p !== null).sort((a, b) => a[1]! - b[1]! || movida(a[0]) - movida(b[0]) || (previa.get(a[0]) ?? 1e9) - (previa.get(b[0]) ?? 1e9) || a[0] - b[0]);
    const final = new Map<number, number | null>([...nueva].map(([id]) => [id, null]));
    orden.forEach(([id], i) => final.set(id, i + 1));
    for (const u of antes) if (final.get(u.id) !== u.prioridadCarga) await tx.unidad.update({ where: { id: u.id }, data: { prioridadCarga: final.get(u.id)! } });
    await auditar({ usuarioId, operacion: "PRIORIDAD_CARGA", modulo: "unidades", antes: Object.fromEntries(antes.map((u) => [u.id, u.prioridadCarga])), despues: Object.fromEntries(final) }, tx);
  });
}
