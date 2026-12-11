-- FB-376: centro de costo de cada empleado; FB-377: empleados que cobran solo el Plus (L2)
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "centro_costo" TEXT,
ADD COLUMN     "solo_plus" BOOLEAN NOT NULL DEFAULT false;
