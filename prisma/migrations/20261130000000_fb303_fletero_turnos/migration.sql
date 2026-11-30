-- FB-303/304: dominio y chofer del fletero a mano; turno / cupo del viaje (aditiva)
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "fletero_acoplado" TEXT,
ADD COLUMN     "fletero_chofer" TEXT,
ADD COLUMN     "fletero_dominio" TEXT,
ADD COLUMN     "turno_cupo" TEXT,
ADD COLUMN     "turno_fecha" DATE,
ADD COLUMN     "turno_hora" TEXT;

