-- FB-240: vacunados y detalle por categoría en el parte de hacienda (aditiva)
-- AlterTable
ALTER TABLE "partes_hacienda" ADD COLUMN     "detalle" JSONB,
ADD COLUMN     "vacunados" INTEGER NOT NULL DEFAULT 0;

