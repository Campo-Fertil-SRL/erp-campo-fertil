-- FB-019: uso del lote por período. Ganado con fechas (usos_ganaderos) y fecha en que cada siembra libera el lote.
-- Aditiva: crea la tabla y una columna; copia las 'hectáreas con ganado' ya cargadas como un período desde hoy (la columna vieja queda intacta, sin uso).
-- AlterTable
ALTER TABLE "siembras" ADD COLUMN     "fecha_fin" DATE;

-- CreateTable
CREATE TABLE "usos_ganaderos" (
    "id" SERIAL NOT NULL,
    "lote_id" INTEGER NOT NULL,
    "hectareas" DECIMAL(12,2) NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usos_ganaderos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usos_ganaderos_lote_id_desde_idx" ON "usos_ganaderos"("lote_id", "desde");

-- AddForeignKey
ALTER TABLE "usos_ganaderos" ADD CONSTRAINT "usos_ganaderos_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Datos: las hectáreas con ganado cargadas hasta ahora pasan a ser un período que empieza hoy, sin fecha de fin
INSERT INTO "usos_ganaderos" ("lote_id", "hectareas", "desde", "observaciones", "es_demo")
SELECT "id", "ha_ganaderas", CURRENT_DATE, 'Ganado cargado antes de v0.12.0 (sin fecha de inicio real)', "es_demo" FROM "lotes" WHERE "ha_ganaderas" IS NOT NULL AND "ha_ganaderas" > 0;
