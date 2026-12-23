-- FB-471: talonario de remito interno por depósito, N° de remito interno en los movimientos de stock y remito del tercero en las labores. Aditiva.
-- AlterTable
ALTER TABLE "depositos" ADD COLUMN     "remito_proximo" INTEGER,
ADD COLUMN     "remito_pto_venta" INTEGER;

-- AlterTable
ALTER TABLE "labores" ADD COLUMN     "remito_tercero" TEXT;

-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "remito_interno" TEXT;

-- CreateIndex
CREATE INDEX "movimientos_stock_remito_interno_idx" ON "movimientos_stock"("remito_interno");

