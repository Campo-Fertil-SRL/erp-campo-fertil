// FB-496: movimiento interno de stock: lo que se consume para la campaña pero no se puede imputar a un campo en especial.
// Sale del stock al costo promedio (como una baja) y su costo entra a la campaña como un gasto general repartido por
// hectáreas entre todas sus siembras. Todo en una transacción: si algo falla, no se registra nada.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { campaniaValida } from "../validaciones";
import { basesDistribucion, crearGasto } from "./gastos";
import { darDeBajaStock, movimientosEnLote } from "./stock";

export const CATEGORIA_MOVIMIENTO_INTERNO = "Consumos internos de stock";

export interface RenglonInterno { articuloId: number; depositoId: number; cantidad: string; lote?: string | null }

export async function registrarMovimientoInterno(m: { ciclo: string; motivo: string; fecha: Date; renglones: RenglonInterno[] }, usuarioId: number): Promise<{ ok: true; cantidad: number; gastoId: number | null } | { ok: false; error: string }> {
  const ciclo = m.ciclo.trim(), motivo = m.motivo.trim();
  if (!campaniaValida(ciclo)) return { ok: false, error: "Elegí la campaña" };
  if (!motivo) return { ok: false, error: "El motivo es obligatorio" };
  if (!(await basesDistribucion({ ciclo }, null)).length) return { ok: false, error: `No hay siembras en la campaña ${ciclo} para repartir el costo por hectáreas` };
  const categoria = await prisma.categoriaGasto.upsert({ where: { nombre: CATEGORIA_MOVIMIENTO_INTERNO }, update: { activo: true }, create: { nombre: CATEGORIA_MOVIMIENTO_INTERNO } });
  let gastoId: number | null = null;
  const r = await movimientosEnLote(m.renglones,
    (x, tx) => darDeBajaStock({ articuloId: x.articuloId, depositoId: x.depositoId, cantidad: x.cantidad, fecha: m.fecha, lote: x.lote, tipo: "INTERNO", motivo: `Campaña ${ciclo}: ${motivo}` }, usuarioId, tx),
    async (tx, movs) => {
      const total = movs.reduce((t, x) => t.add(new Decimal(x.costoTotal.toString())), new Decimal(0));
      if (total.lte(0)) return; // sin costo (productos sin costo cargado): no hay nada que repartir
      const g = await crearGasto({
        fecha: m.fecha.toISOString().slice(0, 10), ciclo, cultivoIds: [], categoriaId: String(categoria.id), clase: "GENERAL", metodo: "HECTAREAS",
        descripcion: `Movimiento interno: ${motivo} (${movs.length} producto${movs.length === 1 ? "" : "s"})`, importe: total.toFixed(2),
      }, usuarioId, tx);
      if (!g.ok) throw new Error(g.error);
      gastoId = g.id;
      await tx.movimientoStock.updateMany({ where: { id: { in: movs.map((x) => x.id) } }, data: { gastoAgricolaId: g.id } });
    });
  return r.ok ? { ...r, gastoId } : r;
}
