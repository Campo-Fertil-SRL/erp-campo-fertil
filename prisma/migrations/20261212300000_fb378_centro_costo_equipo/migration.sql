-- FB-378: centro de costo de las movilidades (equipos)
-- AlterTable
ALTER TABLE "equipos" ADD COLUMN     "centro_costo_id" INTEGER;
-- AddForeignKey
ALTER TABLE "equipos" ADD CONSTRAINT "equipos_centro_costo_id_fkey" FOREIGN KEY ("centro_costo_id") REFERENCES "centros_costo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
