-- FB-167: «Ingreso en planta» en el viaje (aditiva: columna nueva con valor por defecto)
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "va_a_planta" BOOLEAN NOT NULL DEFAULT false;


-- Los viajes que ya tienen su ingreso a planta quedan marcados
UPDATE "viajes" SET "va_a_planta" = true WHERE "id" IN (SELECT "viaje_id" FROM "ingresos_planta" WHERE "viaje_id" IS NOT NULL);
