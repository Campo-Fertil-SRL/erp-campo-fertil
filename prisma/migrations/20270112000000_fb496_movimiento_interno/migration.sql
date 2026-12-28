-- FB-496: movimiento interno de stock: el gasto de la campaña que generó (repartido por hectáreas)
-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "gasto_agricola_id" INTEGER;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_gasto_agricola_id_fkey" FOREIGN KEY ("gasto_agricola_id") REFERENCES "gastos_agricolas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

