// FB-336: borrar el stock de los insumos agrícolas (saldos, lotes y movimientos) para volver a importar el inventario.
// Los productos quedan (nombre, código, grupo, precios). No se toca el stock de un insumo que ya se usó: aplicado en
// una labor, usado en un mantenimiento, recibido por una orden de compra o entregado a un tercero (se avisa cuáles).
// Los saldos y lotes borrados quedan copiados en la auditoría.
import { prisma } from "../db";
import { auditar } from "../auditoria";

async function analizar() {
  const arts = await prisma.articulo.findMany({ where: { tipo: "INSUMO_AGRO", OR: [{ stock: { some: {} } }, { movimientos: { some: {} } }] }, select: { id: true, nombre: true } });
  const ids = arts.map((a) => a.id);
  const usados = await prisma.movimientoStock.findMany({
    where: { articuloId: { in: ids }, OR: [{ laborId: { not: null } }, { mantenimientoId: { not: null } }, { recepcionId: { not: null } }, { tipo: "ENTREGA" }] },
    distinct: ["articuloId"], select: { articuloId: true, laborId: true, mantenimientoId: true, recepcionId: true, tipo: true },
  });
  const motivo = (m: (typeof usados)[number]) => (m.laborId ? "aplicado en una labor" : m.mantenimientoId ? "usado en un mantenimiento" : m.recepcionId ? "recibido por una orden de compra" : "entregado a un tercero");
  const usadoPor = new Map(usados.map((m) => [m.articuloId, motivo(m)]));
  const aBorrar = arts.filter((a) => !usadoPor.has(a.id));
  const omitidos = arts.filter((a) => usadoPor.has(a.id)).map((a) => ({ nombre: a.nombre, motivo: usadoPor.get(a.id)! })).sort((x, y) => x.nombre.localeCompare(y.nombre));
  return { aBorrar, omitidos };
}

/** Cuántos insumos, movimientos y unidades se borrarían, y cuáles no se tocan (ya usados). */
export async function resumenBorrarStockInsumos() {
  const { aBorrar, omitidos } = await analizar();
  const ids = aBorrar.map((a) => a.id);
  const [movs, saldo] = await Promise.all([
    prisma.movimientoStock.count({ where: { articuloId: { in: ids } } }),
    prisma.stockArticulo.aggregate({ where: { articuloId: { in: ids } }, _sum: { cantidad: true } }),
  ]);
  return { insumos: aBorrar.length, movimientos: movs, unidades: Number(saldo._sum.cantidad ?? 0), omitidos };
}

export async function borrarStockInsumos(esperados: number, usuarioId: number): Promise<{ ok: true; insumos: number; movimientos: number } | { ok: false; error: string }> {
  const { aBorrar } = await analizar();
  if (aBorrar.length !== esperados) return { ok: false, error: `Cambiaron los insumos (ahora son ${aBorrar.length}): revisá de nuevo antes de borrar` };
  if (!aBorrar.length) return { ok: false, error: "No hay stock de insumos para borrar" };
  const ids = aBorrar.map((a) => a.id);
  return prisma.$transaction(async (tx) => {
    const [saldos, lotes] = await Promise.all([
      tx.stockArticulo.findMany({ where: { articuloId: { in: ids } }, include: { articulo: { select: { nombre: true } }, deposito: { select: { nombre: true } } } }),
      tx.stockLote.findMany({ where: { articuloId: { in: ids } } }),
    ]);
    const movs = await tx.movimientoStock.deleteMany({ where: { articuloId: { in: ids } } });
    await tx.stockLote.deleteMany({ where: { articuloId: { in: ids } } });
    await tx.stockArticulo.deleteMany({ where: { articuloId: { in: ids } } });
    await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "stock", antes: {
      motivo: "Borrado del stock de insumos para volver a importar el inventario", insumos: ids.length, movimientos: movs.count,
      saldos: saldos.map((s) => ({ articulo: s.articulo.nombre, articuloId: s.articuloId, deposito: s.deposito.nombre, cantidad: s.cantidad.toString(), costoPromedio: s.costoPromedio.toString() })),
      lotes: lotes.map((l) => ({ articuloId: l.articuloId, depositoId: l.depositoId, lote: l.lote, vencimiento: l.vencimiento, cantidad: l.cantidad.toString() })),
    }, despues: null }, tx);
    return { ok: true as const, insumos: ids.length, movimientos: movs.count };
  }, { timeout: 180000 });
}
