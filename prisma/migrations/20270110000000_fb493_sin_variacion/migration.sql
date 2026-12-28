-- FB-493: variación del Plus del mes elegida al importar (null = según la regla del convenio)
-- AlterTable
ALTER TABLE "sueldos_empleado" ADD COLUMN     "sin_variacion" BOOLEAN;

