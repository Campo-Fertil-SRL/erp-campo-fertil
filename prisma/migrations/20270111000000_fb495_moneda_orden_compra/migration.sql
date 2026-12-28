-- FB-495: moneda de cada renglón de la orden de compra (pesos por defecto), totales en dólares aparte y dólar usado en cada recepción
-- AlterTable
ALTER TABLE "items_orden_compra" ADD COLUMN     "moneda" TEXT NOT NULL DEFAULT 'ARS';

-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "gasto_agricola_id" INTEGER;

-- AlterTable
ALTER TABLE "ordenes_compra" ADD COLUMN     "iva_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "subtotal_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "total_usd" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "recepciones" ADD COLUMN     "cotizacion" DECIMAL(14,4);

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_gasto_agricola_id_fkey" FOREIGN KEY ("gasto_agricola_id") REFERENCES "gastos_agricolas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

