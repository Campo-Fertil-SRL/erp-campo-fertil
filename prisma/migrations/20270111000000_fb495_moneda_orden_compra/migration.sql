-- FB-495: moneda de la orden de compra (pesos por defecto) y dólar usado en cada recepción en dólares
-- AlterTable
ALTER TABLE "ordenes_compra" ADD COLUMN     "moneda" TEXT NOT NULL DEFAULT 'ARS';

-- AlterTable
ALTER TABLE "recepciones" ADD COLUMN     "cotizacion" DECIMAL(14,4);

