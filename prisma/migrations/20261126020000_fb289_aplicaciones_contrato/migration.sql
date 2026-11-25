-- FB-289: aplicaciones de egresos de planta a contratos de venta (con toneladas). Tabla nueva; no modifica datos.
-- CreateTable
CREATE TABLE "aplicaciones_contrato" (
    "id" SERIAL NOT NULL,
    "egreso_id" INTEGER NOT NULL,
    "contrato_id" INTEGER NOT NULL,
    "toneladas" DECIMAL(12,3) NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aplicaciones_contrato_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "aplicaciones_contrato_egreso_id_idx" ON "aplicaciones_contrato"("egreso_id");

-- CreateIndex
CREATE INDEX "aplicaciones_contrato_contrato_id_idx" ON "aplicaciones_contrato"("contrato_id");

-- AddForeignKey
ALTER TABLE "aplicaciones_contrato" ADD CONSTRAINT "aplicaciones_contrato_egreso_id_fkey" FOREIGN KEY ("egreso_id") REFERENCES "egresos_planta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aplicaciones_contrato" ADD CONSTRAINT "aplicaciones_contrato_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contratos_cereal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

