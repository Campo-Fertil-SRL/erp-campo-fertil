-- AlterTable
ALTER TABLE "productos_carga" ADD COLUMN     "es_cereal" BOOLEAN NOT NULL DEFAULT false;


-- FB-212: son cereales los que ya se usaron en planta, los de algún cultivo, los que tienen humedad base y los de
-- nombre de cereal u oleaginosa conocido. El resto (fertilizante, broza, etc.) no.
UPDATE "productos_carga" p SET "es_cereal" = TRUE
WHERE p."humedad_base" IS NOT NULL
   OR EXISTS (SELECT 1 FROM "ingresos_planta" i WHERE i."producto_id" = p."id")
   OR EXISTS (SELECT 1 FROM "egresos_planta" e WHERE e."producto_id" = p."id")
   OR EXISTS (SELECT 1 FROM "cultivos" c WHERE c."producto_carga_id" = p."id")
   OR LOWER(TRANSLATE(p."nombre", 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou')) ~ '(soja|maiz|trigo|girasol|sorgo|colza|canola|cebada|avena|centeno|arveja|garbanzo|poroto|mijo|lino|mani|cartamo|camelina)';
