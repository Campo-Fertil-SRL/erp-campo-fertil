-- FB-397: los egresos se aplican a un contrato al liquidarlo (eligiendo las CTG): cada aplicación guarda la liquidación
ALTER TABLE "aplicaciones_contrato" ADD COLUMN     "liquidacion_id" INTEGER;
CREATE INDEX "aplicaciones_contrato_liquidacion_id_idx" ON "aplicaciones_contrato"("liquidacion_id");
ALTER TABLE "aplicaciones_contrato" ADD CONSTRAINT "aplicaciones_contrato_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones_contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;
