-- FB-283: adelanto ya cargado y asociado después a una caja
-- AlterTable
ALTER TABLE "movimientos_tesoreria" ADD COLUMN     "adelanto_asociado" BOOLEAN NOT NULL DEFAULT false;

