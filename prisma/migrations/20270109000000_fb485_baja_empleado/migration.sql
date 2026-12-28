-- FB-485: fecha y motivo de la baja del empleado (liquidación final)
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "fecha_baja" DATE,
ADD COLUMN     "motivo_baja" TEXT;

