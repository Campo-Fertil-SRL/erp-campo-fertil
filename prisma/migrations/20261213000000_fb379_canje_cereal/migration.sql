-- FB-379: canje de cereal por combustible (crédito, recibos y cobro del 10 %) y cargas a cuenta del canje
-- AlterTable
ALTER TABLE "movimientos_acopio" ADD COLUMN     "canje_recibo_id" INTEGER,
ADD COLUMN     "por_canje" BOOLEAN NOT NULL DEFAULT false;
-- CreateTable
CREATE TABLE "canjes_cereal" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "cultivo_id" INTEGER,
    "toneladas" DECIMAL(14,3),
    "precio_tonelada" DECIMAL(14,2),
    "subtotal" DECIMAL(16,2),
    "iva" DECIMAL(16,2),
    "comision" DECIMAL(16,2),
    "comision_iva" DECIMAL(16,2),
    "retencion" DECIMAL(16,2),
    "monto" DECIMAL(16,2) NOT NULL,
    "comprobante" TEXT,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canjes_cereal_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "canjes_cereal_proveedor_id_fecha_idx" ON "canjes_cereal"("proveedor_id", "fecha");
-- AddForeignKey
ALTER TABLE "movimientos_acopio" ADD CONSTRAINT "movimientos_acopio_canje_recibo_id_fkey" FOREIGN KEY ("canje_recibo_id") REFERENCES "canjes_cereal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "canjes_cereal" ADD CONSTRAINT "canjes_cereal_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "canjes_cereal" ADD CONSTRAINT "canjes_cereal_cultivo_id_fkey" FOREIGN KEY ("cultivo_id") REFERENCES "cultivos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
