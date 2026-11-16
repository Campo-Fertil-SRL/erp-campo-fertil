-- AlterTable
ALTER TABLE "proveedores" ADD COLUMN     "es_fletero" BOOLEAN NOT NULL DEFAULT false;


-- FB-204: pasan a Fleteros los proveedores de rubro transporte / fletero y los que ya figuran como fletero en algún viaje
UPDATE "proveedores" p SET "es_fletero" = TRUE
WHERE UPPER(COALESCE(p."rubro", '')) IN ('TRANSPORTE', 'FLETERO')
   OR EXISTS (SELECT 1 FROM "viajes" v WHERE v."transportista_id" = p."id");
