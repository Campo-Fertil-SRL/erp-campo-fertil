-- FB-496: movimiento interno de stock: el gasto de la campaña que generó (repartido por hectáreas)
-- La columna y su clave ya las crea la migración de FB-495 (20270111000000): acá solo
-- se asegura que existan, sin fallar si ya están (en v0.99.0 fallaba por eso y el
-- sistema no arrancaba).
-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN IF NOT EXISTS "gasto_agricola_id" INTEGER;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'movimientos_stock_gasto_agricola_id_fkey') THEN
    ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_gasto_agricola_id_fkey" FOREIGN KEY ("gasto_agricola_id") REFERENCES "gastos_agricolas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
