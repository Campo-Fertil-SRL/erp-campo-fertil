-- FB-412: lo que cada recibo del canje aplica a cada factura del proveedor (pagos en partes)
-- CreateTable
CREATE TABLE "aplicaciones_recibo_canje" (
    "id" SERIAL NOT NULL,
    "recibo_id" INTEGER NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "factura" TEXT NOT NULL,
    "monto" DECIMAL(16,2) NOT NULL,
    CONSTRAINT "aplicaciones_recibo_canje_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "aplicaciones_recibo_canje_proveedor_id_factura_idx" ON "aplicaciones_recibo_canje"("proveedor_id", "factura");
-- AddForeignKey
ALTER TABLE "aplicaciones_recibo_canje" ADD CONSTRAINT "aplicaciones_recibo_canje_recibo_id_fkey" FOREIGN KEY ("recibo_id") REFERENCES "canjes_cereal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
