-- FB-457: la paritaria se resta del precio por t (antes del factor). Aditiva: las liquidaciones existentes quedan en false.
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "paritaria_en_precio" BOOLEAN NOT NULL DEFAULT false;

