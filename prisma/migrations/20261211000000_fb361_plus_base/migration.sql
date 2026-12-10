-- FB-361: Plus base de un mes no importado (para calcular el del mes siguiente)
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "plus_base" DECIMAL(14,2),
ADD COLUMN     "plus_base_periodo" TEXT;
