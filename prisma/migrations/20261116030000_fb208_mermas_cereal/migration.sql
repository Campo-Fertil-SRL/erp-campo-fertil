-- AlterTable
ALTER TABLE "productos_carga" ADD COLUMN     "merma_manipuleo" DECIMAL(6,3),
ADD COLUMN     "merma_volatil" DECIMAL(6,3),
ADD COLUMN     "merma_zaranda" DECIMAL(6,3);

-- CreateTable
CREATE TABLE "mermas_humedad" (
    "id" SERIAL NOT NULL,
    "producto_id" INTEGER NOT NULL,
    "humedad" DECIMAL(5,2) NOT NULL,
    "porcentaje" DECIMAL(6,3) NOT NULL,

    CONSTRAINT "mermas_humedad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mermas_humedad_producto_id_humedad_key" ON "mermas_humedad"("producto_id", "humedad");

-- AddForeignKey
ALTER TABLE "mermas_humedad" ADD CONSTRAINT "mermas_humedad_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE CASCADE ON UPDATE CASCADE;

