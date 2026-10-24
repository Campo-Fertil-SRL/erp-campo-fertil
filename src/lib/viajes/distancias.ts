// Km por recorrido (FB-100): origen ↔ destino (sirve para la ida y la vuelta). Se aprenden del primer viaje con km de
// ese recorrido (manual o importado) y se proponen al cargar un viaje nuevo; se pueden corregir a mano en Distancias.
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";

const SIN_ESPECIFICAR = ["Origen sin especificar", "Destino sin especificar"];
export const par = (a: number, b: number) => (a < b ? { lugarAId: a, lugarBId: b } : { lugarAId: b, lugarBId: a });

/** Km guardados del recorrido (null si no se conocen). */
export async function distanciaEntre(origenId: number, destinoId: number, db: Tx | typeof prisma = prisma): Promise<number | null> {
  if (!origenId || !destinoId || origenId === destinoId) return null;
  const x = await db.distancia.findUnique({ where: { lugarAId_lugarBId: par(origenId, destinoId) } });
  return x?.km ?? null;
}

/** Guarda los km del recorrido si todavía no se conocen (nunca pisa una distancia ya cargada). */
export async function aprenderDistancia(db: Tx | typeof prisma, origenId: number, destinoId: number, km: number | null | undefined, usuarioId?: number | null) {
  if (!km || km <= 0 || !origenId || !destinoId || origenId === destinoId) return false;
  const lugares = await db.lugar.findMany({ where: { id: { in: [origenId, destinoId] } }, select: { nombre: true } });
  if (lugares.some((l) => SIN_ESPECIFICAR.includes(l.nombre))) return false;
  const clave = par(origenId, destinoId);
  if (await db.distancia.findUnique({ where: { lugarAId_lugarBId: clave } })) return false;
  await db.distancia.create({ data: { ...clave, km, fuente: "VIAJE", usuarioId: usuarioId ?? null } });
  return true;
}

/** Carga o corrección manual de una distancia (FB-100). */
export async function guardarDistancia(origenId: number, destinoId: number, km: number, usuarioId: number) {
  if (!origenId || !destinoId) throw new Error("Elegí el origen y el destino");
  if (origenId === destinoId) throw new Error("El destino debe ser distinto del origen");
  if (!Number.isInteger(km) || km <= 0 || km > 5000) throw new Error("Km inválidos (número entero, hasta 5.000)");
  const clave = par(origenId, destinoId);
  const antes = await prisma.distancia.findUnique({ where: { lugarAId_lugarBId: clave } });
  const x = await prisma.distancia.upsert({ where: { lugarAId_lugarBId: clave }, create: { ...clave, km, fuente: "MANUAL", usuarioId }, update: { km, fuente: "MANUAL", usuarioId } });
  await auditar({ usuarioId, operacion: antes ? "EDITAR" : "CREAR", modulo: "lugares", registroId: x.id, antes, despues: { distancia: x } });
  return x;
}
