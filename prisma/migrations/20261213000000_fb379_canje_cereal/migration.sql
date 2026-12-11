-- FB-379: canje de cereal por combustible (cuenta por proveedor)
-- CreateTable
CREATE TABLE "canjes_cereal" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "cultivo_id" INTEGER NOT NULL,
    "toneladas" DECIMAL(14,3) NOT NULL,
    "precio_tonelada" DECIMAL(14,2) NOT NULL,
    "monto" DECIMAL(16,2) NOT NULL,
    "movimiento_acopio_id" INTEGER,
    "comprobante" TEXT,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canjes_cereal_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "canjes_cereal_movimiento_acopio_id_key" ON "canjes_cereal"("movimiento_acopio_id");
-- CreateIndex
CREATE INDEX "canjes_cereal_proveedor_id_fecha_idx" ON "canjes_cereal"("proveedor_id", "fecha");
-- AddForeignKey
ALTER TABLE "canjes_cereal" ADD CONSTRAINT "canjes_cereal_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "canjes_cereal" ADD CONSTRAINT "canjes_cereal_cultivo_id_fkey" FOREIGN KEY ("cultivo_id") REFERENCES "cultivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "canjes_cereal" ADD CONSTRAINT "canjes_cereal_movimiento_acopio_id_fkey" FOREIGN KEY ("movimiento_acopio_id") REFERENCES "movimientos_acopio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
