-- FB-375: ajuste del Plus del mes
-- AlterTable
ALTER TABLE "sueldos_empleado" ADD COLUMN     "ajuste_plus" DECIMAL(14,2) NOT NULL DEFAULT 0;
