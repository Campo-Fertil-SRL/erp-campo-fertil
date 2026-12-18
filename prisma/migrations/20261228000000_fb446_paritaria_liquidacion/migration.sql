-- FB-446: paritaria por t en la liquidación (aditiva)
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "paritaria_gasto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paritaria_tn" DECIMAL(14,4);

