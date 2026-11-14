-- AlterTable
ALTER TABLE "cosechas" ADD COLUMN     "ingreso_planta_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "cosechas_ingreso_planta_id_key" ON "cosechas"("ingreso_planta_id");

-- AddForeignKey
ALTER TABLE "cosechas" ADD CONSTRAINT "cosechas_ingreso_planta_id_fkey" FOREIGN KEY ("ingreso_planta_id") REFERENCES "ingresos_planta"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- FB-201: cada ingreso a planta propio (no anulado, también los «directo») con lote genera la cosecha de la
-- siembra de ese cereal en ese lote (en la campaña del ingreso si la tiene; la última sembrada hasta la fecha del
-- ingreso). El destino lo da el egreso: no se completa.
INSERT INTO "cosechas" ("siembra_id", "fecha", "toneladas", "humedad", "observaciones", "ingreso", "ingreso_planta_id", "actualizado_en")
SELECT s."id", i."fecha", ROUND(i."kg_con_merma" / 1000.0, 3), i."humedad",
       'Ingreso a planta I-' || LPAD(i."numero"::text, 5, '0'), 0, i."id", NOW()
FROM "ingresos_planta" i
CROSS JOIN LATERAL (
  SELECT s."id" FROM "siembras" s JOIN "cultivos" c ON c."id" = s."cultivo_id"
  WHERE s."lote_id" = i."lote_id" AND s."activo" AND c."producto_carga_id" = i."producto_id"
    AND (i."campania_id" IS NULL OR s."campania_id" = i."campania_id")
  ORDER BY (s."fecha_siembra" IS NULL OR s."fecha_siembra" <= i."fecha") DESC, s."fecha_siembra" DESC NULLS LAST, s."id" DESC
  LIMIT 1
) s
WHERE NOT i."anulado" AND i."operacion" = 'PROPIO' AND i."lote_id" IS NOT NULL;
