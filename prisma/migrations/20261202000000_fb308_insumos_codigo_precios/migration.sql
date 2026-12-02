-- FB-308: código, precio de costo y de venta de los artículos (aditiva)
-- AlterTable
ALTER TABLE "articulos" ADD COLUMN     "codigo" TEXT,
ADD COLUMN     "moneda_precio" TEXT NOT NULL DEFAULT 'ARS',
ADD COLUMN     "precio_costo" DECIMAL(16,4),
ADD COLUMN     "precio_venta" DECIMAL(16,4);

-- CreateIndex
CREATE UNIQUE INDEX "articulos_codigo_key" ON "articulos"("codigo");

