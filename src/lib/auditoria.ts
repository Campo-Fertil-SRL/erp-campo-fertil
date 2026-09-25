import type { Tx } from "./db";
import { prisma } from "./db";

type Json = Record<string, unknown> | null | undefined;

/** Convierte un registro de Prisma (Decimal, Date) a JSON plano para guardar en auditoría. */
export function aJson(obj: unknown): Record<string, unknown> | null {
  if (!obj) return null;
  return JSON.parse(JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

/** Devuelve solo los campos que cambiaron, para no inflar la auditoría. */
export function diferencias(antes: Json, despues: Json) {
  const a: Record<string, unknown> = {};
  const d: Record<string, unknown> = {};
  const A = aJson(antes) ?? {};
  const D = aJson(despues) ?? {};
  for (const k of new Set([...Object.keys(A), ...Object.keys(D)])) {
    if (k === "actualizadoEn" || k === "creadoEn") continue;
    if (JSON.stringify(A[k]) !== JSON.stringify(D[k])) {
      a[k] = A[k] ?? null;
      d[k] = D[k] ?? null;
    }
  }
  return { antes: a, despues: d, hayCambios: Object.keys(d).length > 0 };
}

export async function auditar(
  params: { usuarioId: number | null; operacion: string; modulo: string; registroId?: string | number | null; antes?: Json; despues?: Json },
  tx: Tx | typeof prisma = prisma,
) {
  await tx.auditoria.create({
    data: {
      usuarioId: params.usuarioId,
      operacion: params.operacion,
      modulo: params.modulo,
      registroId: params.registroId != null ? String(params.registroId) : null,
      antes: (aJson(params.antes) ?? undefined) as never,
      despues: (aJson(params.despues) ?? undefined) as never,
    },
  });
}
