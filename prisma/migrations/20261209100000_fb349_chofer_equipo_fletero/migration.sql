-- FB-349: equipo que maneja cada chofer de un fletero (aditiva)
-- AlterTable
ALTER TABLE "choferes_fletero" ADD COLUMN     "equipo_id" INTEGER;

-- AddForeignKey
ALTER TABLE "choferes_fletero" ADD CONSTRAINT "choferes_fletero_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos_fletero"("id") ON DELETE SET NULL ON UPDATE CASCADE;

