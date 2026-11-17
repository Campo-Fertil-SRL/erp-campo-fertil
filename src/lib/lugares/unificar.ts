// Unificar orígenes y destinos repetidos (FB-207): ej. «Pto. Quequén», «Puerto Quequen» y «Quequén» son el mismo lugar.
// Todo lo de los repetidos (viajes como origen, destino o retorno, tarifas y distancias) pasa al lugar que queda, en
// una sola transacción. Los repetidos no se borran: quedan inactivos y marcados como unificados en el que queda, y su
// nombre sirve de alias (al importar una planilla o crear rápido desde un viaje se toma el que queda). Queda en la auditoría.
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";

export const normLugar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Cuánto tiene cada lugar (para mostrar antes de unificar). */
export async function movimientosDeLugares(ids: number[], db: Tx | typeof prisma = prisma) {
  const [vo, vd, ro, rd, to, td, da, dbb] = await Promise.all([
    db.viaje.groupBy({ by: ["origenId"], where: { origenId: { in: ids } }, _count: true }),
    db.viaje.groupBy({ by: ["destinoId"], where: { destinoId: { in: ids } }, _count: true }),
    db.viaje.groupBy({ by: ["retornoOrigenId"], where: { retornoOrigenId: { in: ids } }, _count: true }),
    db.viaje.groupBy({ by: ["retornoDestinoId"], where: { retornoDestinoId: { in: ids } }, _count: true }),
    db.tarifa.groupBy({ by: ["origenId"], where: { origenId: { in: ids } }, _count: true }),
    db.tarifa.groupBy({ by: ["destinoId"], where: { destinoId: { in: ids } }, _count: true }),
    db.distancia.groupBy({ by: ["lugarAId"], where: { lugarAId: { in: ids } }, _count: true }),
    db.distancia.groupBy({ by: ["lugarBId"], where: { lugarBId: { in: ids } }, _count: true }),
  ]);
  const de = (l: Record<string, unknown>[], k: string, id: number) => (l.find((x) => x[k] === id)?._count as number | undefined) ?? 0;
  return new Map(ids.map((id) => [id, {
    viajes: de(vo, "origenId", id) + de(vd, "destinoId", id) + de(ro, "retornoOrigenId", id) + de(rd, "retornoDestinoId", id),
    tarifas: de(to, "origenId", id) + de(td, "destinoId", id),
    distancias: de(da, "lugarAId", id) + de(dbb, "lugarBId", id),
  }]));
}

export async function unificarLugares(destinoId: number, origenIds: number[], usuarioId: number) {
  const ids = [...new Set(origenIds)].filter((x) => x !== destinoId);
  if (!destinoId || !ids.length) return { ok: false as const, error: "Elegí el lugar que queda y al menos un repetido distinto" };
  return prisma.$transaction(async (tx) => {
    const destino = await tx.lugar.findUnique({ where: { id: destinoId } });
    const origenes = await tx.lugar.findMany({ where: { id: { in: ids } } });
    if (!destino || origenes.length !== ids.length) return { ok: false as const, error: "Lugar inexistente" };
    if (destino.unificadoEnId) return { ok: false as const, error: `${destino.nombre} ya fue unificado en otro lugar: elegí ese como el que queda` };
    const antes = await movimientosDeLugares(ids, tx);
    const en = { in: ids };
    const r = {
      viajes: (await tx.viaje.updateMany({ where: { origenId: en }, data: { origenId: destinoId } })).count
        + (await tx.viaje.updateMany({ where: { destinoId: en }, data: { destinoId } })).count
        + (await tx.viaje.updateMany({ where: { retornoOrigenId: en }, data: { retornoOrigenId: destinoId } })).count
        + (await tx.viaje.updateMany({ where: { retornoDestinoId: en }, data: { retornoDestinoId: destinoId } })).count,
      tarifas: (await tx.tarifa.updateMany({ where: { origenId: en }, data: { origenId: destinoId } })).count
        + (await tx.tarifa.updateMany({ where: { destinoId: en }, data: { destinoId } })).count,
      distancias: 0,
    };
    // Distancias: el par se guarda ordenado y es único. Si el recorrido ya existe con el que queda, se conserva ese
    // (la cargada a mano le gana a la aprendida de un viaje); si queda de un lugar a sí mismo, se borra.
    const dist = await tx.distancia.findMany({ where: { OR: [{ lugarAId: en }, { lugarBId: en }] } });
    for (const d of dist) {
      const a = ids.includes(d.lugarAId) ? destinoId : d.lugarAId;
      const b = ids.includes(d.lugarBId) ? destinoId : d.lugarBId;
      const [x, y] = a < b ? [a, b] : [b, a];
      if (x === y) { await tx.distancia.delete({ where: { id: d.id } }); continue; }
      const ya = await tx.distancia.findUnique({ where: { lugarAId_lugarBId: { lugarAId: x, lugarBId: y } } });
      if (ya && ya.id !== d.id) {
        if (ya.fuente !== "MANUAL" && d.fuente === "MANUAL") await tx.distancia.update({ where: { id: ya.id }, data: { km: d.km, fuente: "MANUAL" } });
        await tx.distancia.delete({ where: { id: d.id } });
      } else {
        await tx.distancia.update({ where: { id: d.id }, data: { lugarAId: x, lugarBId: y } });
      }
      r.distancias++;
    }
    // Los que ya estaban unificados en un repetido pasan a apuntar al que queda
    await tx.lugar.updateMany({ where: { unificadoEnId: en }, data: { unificadoEnId: destinoId } });
    for (const o of origenes) {
      await tx.lugar.update({ where: { id: o.id }, data: { activo: false, revisar: false, unificadoEnId: destinoId,
        observaciones: [o.observaciones, `Unificado en «${destino.nombre}» el ${new Date().toLocaleDateString("es-AR")}`].filter(Boolean).join(" · ").slice(0, 2000) } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "lugares", registroId: o.id, antes: { ...o, movimientos: antes.get(o.id) }, despues: { unificadoEn: destino.nombre, unificadoEnId: destinoId, activo: false } }, tx);
    }
    // Lo que le falta al que queda (localidad, provincia, zona, km desde la base) se toma de un repetido
    const falta = <K extends "localidad" | "provincia" | "zonaId" | "kmDesdeBase">(k: K) => (destino[k] == null ? origenes.find((o) => o[k] != null)?.[k] ?? null : null);
    const completar = Object.fromEntries((["localidad", "provincia", "zonaId", "kmDesdeBase"] as const).map((k) => [k, falta(k)]).filter(([, v]) => v != null));
    if (Object.keys(completar).length) await tx.lugar.update({ where: { id: destinoId }, data: completar });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "lugares", registroId: destinoId, despues: { unificaA: origenes.map((o) => o.nombre), movidos: r, completado: completar } }, tx);
    return { ok: true as const, r, destino: destino.nombre, nombres: origenes.map((o) => o.nombre) };
  });
}

/** Nombre (normalizado) → lugar que corresponde, siguiendo las unificaciones (para importaciones y altas rápidas). */
export async function mapaNombresLugares(db: Tx | typeof prisma = prisma) {
  const todos = await db.lugar.findMany({ select: { id: true, nombre: true, unificadoEnId: true } });
  const porId = new Map(todos.map((c) => [c.id, c]));
  const final = (c: (typeof todos)[number]) => { let x = c; for (let i = 0; x.unificadoEnId && i < 10; i++) x = porId.get(x.unificadoEnId) ?? x; return x; };
  const m = new Map<string, { id: number; nombre: string }>();
  for (const c of todos) { const f = final(c); if (!m.has(normLugar(c.nombre)) || !c.unificadoEnId) m.set(normLugar(c.nombre), { id: f.id, nombre: f.nombre }); }
  return { buscar: (texto: string) => m.get(normLugar(texto)) ?? null };
}
