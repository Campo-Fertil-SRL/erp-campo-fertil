// Unificar clientes repetidos (FB-159): ej. «Wagner Ruben» y «Wagner» son el mismo. Todo lo de los repetidos (viajes,
// comprobantes, cobranzas, tarifas, reglas de comisión) pasa al cliente que queda, en una sola transacción. Los
// repetidos no se borran: quedan inactivos y marcados como unificados en el que queda, y su nombre sirve de alias
// (al importar una planilla con «Wagner Ruben» se toma «Wagner»). Queda en la auditoría.
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Cuánto tiene cada cliente (para mostrar antes de unificar). */
export async function movimientosDeClientes(ids: number[], db: Tx | typeof prisma = prisma) {
  const [viajes, comprobantes, cobranzas, tarifas, reglas] = await Promise.all([
    db.viaje.groupBy({ by: ["clienteId"], where: { clienteId: { in: ids } }, _count: true }),
    db.comprobanteCliente.groupBy({ by: ["clienteId"], where: { clienteId: { in: ids } }, _count: true }),
    db.cobranza.groupBy({ by: ["clienteId"], where: { clienteId: { in: ids } }, _count: true }),
    db.tarifa.groupBy({ by: ["clienteId"], where: { clienteId: { in: ids } }, _count: true }),
    db.reglaComisionChofer.groupBy({ by: ["clienteId"], where: { clienteId: { in: ids } }, _count: true }),
  ]);
  const de = (l: { clienteId: number | null; _count: number }[], id: number) => l.find((x) => x.clienteId === id)?._count ?? 0;
  return new Map(ids.map((id) => [id, { viajes: de(viajes, id), comprobantes: de(comprobantes, id), cobranzas: de(cobranzas, id), tarifas: de(tarifas, id), reglas: de(reglas, id) }]));
}

export async function unificarClientes(destinoId: number, origenIds: number[], usuarioId: number) {
  const ids = [...new Set(origenIds)].filter((x) => x !== destinoId);
  if (!destinoId || !ids.length) return { ok: false as const, error: "Elegí el cliente que queda y al menos un repetido distinto" };
  return prisma.$transaction(async (tx) => {
    const destino = await tx.cliente.findUnique({ where: { id: destinoId } });
    const origenes = await tx.cliente.findMany({ where: { id: { in: ids } } });
    if (!destino || origenes.length !== ids.length) return { ok: false as const, error: "Cliente inexistente" };
    if (destino.unificadoEnId) return { ok: false as const, error: `${destino.razonSocial} ya fue unificado en otro cliente: elegí ese como el que queda` };
    if (origenes.some((o) => o.interno !== destino.interno)) return { ok: false as const, error: "No se puede unificar la propia empresa (Campo Fértil) con un cliente de afuera" };
    const antes = await movimientosDeClientes(ids, tx);
    const where = { clienteId: { in: ids } };
    const r = {
      viajes: (await tx.viaje.updateMany({ where, data: { clienteId: destinoId } })).count,
      comprobantes: (await tx.comprobanteCliente.updateMany({ where, data: { clienteId: destinoId } })).count,
      cobranzas: (await tx.cobranza.updateMany({ where, data: { clienteId: destinoId } })).count,
      tarifas: (await tx.tarifa.updateMany({ where, data: { clienteId: destinoId } })).count,
      reglas: (await tx.reglaComisionChofer.updateMany({ where, data: { clienteId: destinoId } })).count,
    };
    // Los que ya estaban unificados en un repetido pasan a apuntar al que queda
    await tx.cliente.updateMany({ where: { unificadoEnId: { in: ids } }, data: { unificadoEnId: destinoId } });
    for (const o of origenes) {
      await tx.cliente.update({ where: { id: o.id }, data: { activo: false, unificadoEnId: destinoId, cuit: null,
        observaciones: [o.observaciones, `Unificado en «${destino.razonSocial}» el ${new Date().toLocaleDateString("es-AR")}${o.cuit ? ` (CUIT ${o.cuit})` : ""}`].filter(Boolean).join(" · ").slice(0, 2000) } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "clientes", registroId: o.id, antes: { ...o, movimientos: antes.get(o.id) }, despues: { unificadoEn: destino.razonSocial, unificadoEnId: destinoId, activo: false } }, tx);
    }
    // Si el que queda no tiene CUIT y un repetido sí, se lo pasa
    const cuit = !destino.cuit ? origenes.find((o) => o.cuit)?.cuit : null;
    if (cuit) await tx.cliente.update({ where: { id: destinoId }, data: { cuit } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "clientes", registroId: destinoId, despues: { unificaA: origenes.map((o) => o.razonSocial), movidos: r } }, tx);
    return { ok: true as const, r, destino: destino.razonSocial, nombres: origenes.map((o) => o.razonSocial) };
  });
}

/** Nombre (normalizado) → cliente que corresponde, siguiendo las unificaciones (para importaciones y altas rápidas). */
export async function mapaNombresClientes(db: Tx | typeof prisma = prisma) {
  const todos = await db.cliente.findMany({ select: { id: true, razonSocial: true, unificadoEnId: true } });
  const porId = new Map(todos.map((c) => [c.id, c]));
  const final = (c: (typeof todos)[number]) => { let x = c; for (let i = 0; x.unificadoEnId && i < 10; i++) x = porId.get(x.unificadoEnId) ?? x; return x; };
  const m = new Map<string, { id: number; razonSocial: string; alias: boolean }>();
  for (const c of todos) { const f = final(c); if (!m.has(norm(c.razonSocial)) || !c.unificadoEnId) m.set(norm(c.razonSocial), { id: f.id, razonSocial: f.razonSocial, alias: f.id !== c.id }); }
  return { buscar: (texto: string) => m.get(norm(texto)) ?? null };
}
