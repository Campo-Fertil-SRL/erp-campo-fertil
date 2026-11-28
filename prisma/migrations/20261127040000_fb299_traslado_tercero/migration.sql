-- FB-299: traslado de hacienda a un tercero (aditiva)
-- AlterTable
ALTER TABLE "movimientos_hacienda" ADD COLUMN     "destino_tercero" TEXT;

