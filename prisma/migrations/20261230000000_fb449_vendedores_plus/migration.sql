-- FB-449: vendedores y si la actualización del Plus del mes les llega (aditiva)
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "es_vendedor" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "porcentajes_convenio" ADD COLUMN     "aplica_vendedores" BOOLEAN NOT NULL DEFAULT true;

