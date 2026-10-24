-- FB-100: km por recorrido (origen ↔ destino) para proponerlos al cargar un viaje. Aditiva: crea una tabla y la
-- completa con los km del último viaje de cada recorrido que ya los tenga (no cambia ningún viaje).
-- CreateTable
CREATE TABLE "distancias" (
    "id" SERIAL NOT NULL,
    "lugar_a_id" INTEGER NOT NULL,
    "lugar_b_id" INTEGER NOT NULL,
    "km" INTEGER NOT NULL,
    "fuente" TEXT NOT NULL DEFAULT 'VIAJE',
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "distancias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "distancias_lugar_a_id_lugar_b_id_key" ON "distancias"("lugar_a_id", "lugar_b_id");

-- AddForeignKey
ALTER TABLE "distancias" ADD CONSTRAINT "distancias_lugar_a_id_fkey" FOREIGN KEY ("lugar_a_id") REFERENCES "lugares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "distancias" ADD CONSTRAINT "distancias_lugar_b_id_fkey" FOREIGN KEY ("lugar_b_id") REFERENCES "lugares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Distancias ya conocidas por los viajes cargados (el más reciente de cada recorrido, sin los lugares «sin especificar»)
INSERT INTO "distancias" ("lugar_a_id", "lugar_b_id", "km", "fuente", "actualizado_en")
SELECT DISTINCT ON (LEAST(v."origen_id", v."destino_id"), GREATEST(v."origen_id", v."destino_id"))
  LEAST(v."origen_id", v."destino_id"), GREATEST(v."origen_id", v."destino_id"), COALESCE(v."km_cargados", v."km_reales"), 'VIAJE', CURRENT_TIMESTAMP
FROM "viajes" v
JOIN "lugares" o ON o."id" = v."origen_id"
JOIN "lugares" d ON d."id" = v."destino_id"
WHERE v."estado" <> 'CANCELADO' AND COALESCE(v."km_cargados", v."km_reales") > 0 AND v."origen_id" <> v."destino_id"
  AND o."nombre" NOT IN ('Origen sin especificar', 'Destino sin especificar') AND d."nombre" NOT IN ('Origen sin especificar', 'Destino sin especificar')
ORDER BY LEAST(v."origen_id", v."destino_id"), GREATEST(v."origen_id", v."destino_id"), v."fecha" DESC, v."id" DESC
ON CONFLICT DO NOTHING;
