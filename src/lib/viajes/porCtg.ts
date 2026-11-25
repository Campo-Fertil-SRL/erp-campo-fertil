// FB-288: buscar un viaje por su CTG / carta de porte (para imputarle un gasto desde la caja).
import { prisma } from "../db";
import type { ViajeCtg } from "./tiposGasto";
export type { ViajeCtg } from "./tiposGasto";
const norm = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");

/** El viaje (no cancelado) con ese CTG; si hay varios, el más reciente. */
export async function viajePorCtg(ctg: string): Promise<ViajeCtg | null> {
  const t = norm(ctg ?? "");
  if (t.length < 3) return null;
  const cand = await prisma.viaje.findMany({
    where: { estado: { not: "CANCELADO" }, cartaPorte: { contains: t.replace(/\D/g, "").slice(-3) || t, mode: "insensitive" } },
    include: { camion: true, acoplado: true, chofer: true, origen: true, destino: true },
    orderBy: { fecha: "desc" }, take: 500,
  });
  const v = cand.find((x) => norm(x.cartaPorte ?? "") === t);
  if (!v) return null;
  const dom = (e: { patente: string | null; interno: string } | null) => (e ? e.patente ?? e.interno : null);
  const r: Omit<ViajeCtg, "texto"> = {
    id: v.id, camionId: v.camionId, numero: `V-${String(v.numero).padStart(5, "0")}`, fecha: v.fecha.toISOString().slice(0, 10), estado: v.estado,
    camion: dom(v.camion), acoplado: dom(v.acoplado), chofer: v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : null,
    recorrido: `${v.origen.nombre} → ${v.destino.nombre}`,
  };
  const f = r.fecha.split("-").reverse().join("/");
  return { ...r, texto: [`${r.numero} del ${f}`, [r.camion, r.acoplado].filter(Boolean).join(" + ") || "sin equipo", r.chofer, r.recorrido].filter(Boolean).join(" · ") };
}
