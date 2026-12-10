-- FB-362: sueldos fijos (sin recibo) y si cobran el Plus
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "cobra_plus" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sueldo_fijo" DECIMAL(14,2);
-- AlterTable
ALTER TABLE "sueldos_empleado" ADD COLUMN     "sin_recibo" BOOLEAN NOT NULL DEFAULT false;
