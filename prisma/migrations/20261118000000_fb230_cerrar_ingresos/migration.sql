-- AlterTable
ALTER TABLE "ingresos_planta" ADD COLUMN     "cerrado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cerrado_en" TIMESTAMP(3);

