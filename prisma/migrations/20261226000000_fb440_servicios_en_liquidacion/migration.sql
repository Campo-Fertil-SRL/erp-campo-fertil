-- FB-440: servicios del comprador descontados en la liquidación (aditiva)
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "detalle_servicios" JSONB,
ADD COLUMN     "servicios_descontados" DECIMAL(16,2);
