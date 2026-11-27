-- FB-298: animales movidos entre campos en el parte diario (aditiva)
-- AlterTable
ALTER TABLE "partes_hacienda" ADD COLUMN     "movidos" INTEGER NOT NULL DEFAULT 0;

