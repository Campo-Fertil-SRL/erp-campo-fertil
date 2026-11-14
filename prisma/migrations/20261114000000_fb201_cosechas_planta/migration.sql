-- AlterTable
ALTER TABLE "cosechas" ADD COLUMN     "ingreso_planta_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "cosechas_ingreso_planta_id_key" ON "cosechas"("ingreso_planta_id");

-- AddForeignKey
ALTER TABLE "cosechas" ADD CONSTRAINT "cosechas_ingreso_planta_id_fkey" FOREIGN KEY ("ingreso_planta_id") REFERENCES "ingresos_planta"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- FB-201: cada ingreso a planta propio (no anulado) con campaña y lote genera la cosecha de su siembra
-- (misma campaña, lote y cultivo de ese cereal). Si hay más de una siembra de ese cereal, la primera sembrada.
INSERT INTO "cosechas" ("siembra_id", "fecha", "toneladas", "humedad", "destino", "observaciones", "ingreso", "ingreso_planta_id", "actualizado_en")
SELECT DISTINCT ON (i."id") s."id", i."fecha", ROUND(i."kg_con_merma" / 1000.0, 3), i."humedad",
       CASE WHEN i."directo" THEN 'Directo (no pasó por planta)' ELSE 'Planta' END,
       'Ingreso a planta I-' || LPAD(i."numero"::text, 5, '0'), 0, i."id", NOW()
FROM "ingresos_planta" i
JOIN "siembras" s ON s."campania_id" = i."campania_id" AND s."lote_id" = i."lote_id" AND s."activo"
JOIN "cultivos" c ON c."id" = s."cultivo_id" AND c."producto_carga_id" = i."producto_id"
WHERE NOT i."anulado" AND i."operacion" = 'PROPIO'
ORDER BY i."id", s."fecha_siembra" ASC NULLS LAST, s."id";
