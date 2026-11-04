-- FB-150: categorías de gastos de flota configurables (aditiva: no cambia ni borra datos)
CREATE TABLE "categorias_gasto_flota" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "linea" TEXT NOT NULL DEFAULT 'otros',
    "orden" INTEGER NOT NULL DEFAULT 100,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "categorias_gasto_flota_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "categorias_gasto_flota_codigo_key" ON "categorias_gasto_flota"("codigo");
CREATE UNIQUE INDEX "categorias_gasto_flota_nombre_key" ON "categorias_gasto_flota"("nombre");

-- Las de siempre (mismas líneas del resultado que antes) y Peaje
INSERT INTO "categorias_gasto_flota" ("codigo", "nombre", "linea", "orden") VALUES
  ('LEYES_SOCIALES', 'Leyes sociales', 'leyesSociales', 10),
  ('SEGURO', 'Seguro', 'gastosFijos', 20),
  ('PATENTE', 'Patente', 'gastosFijos', 30),
  ('RASTREO', 'Rastreo satelital', 'gastosFijos', 40),
  ('VTV', 'Revisión técnica (VTV / RTO)', 'revisionTecnica', 50),
  ('PEAJE', 'Peaje', 'peajes', 55),
  ('LAVADO', 'Lavado', 'otros', 60),
  ('MULTA', 'Multa', 'otros', 70),
  ('OTRO', 'Otro', 'otros', 999);

ALTER TABLE "gastos_flota" ADD COLUMN "categoria_id" INTEGER;
UPDATE "gastos_flota" g SET "categoria_id" = c."id" FROM "categorias_gasto_flota" c WHERE c."codigo" = g."categoria";
UPDATE "gastos_flota" SET "categoria_id" = (SELECT "id" FROM "categorias_gasto_flota" WHERE "codigo" = 'OTRO') WHERE "categoria_id" IS NULL;
CREATE INDEX "gastos_flota_categoria_id_idx" ON "gastos_flota"("categoria_id");
ALTER TABLE "gastos_flota" ADD CONSTRAINT "gastos_flota_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "categorias_gasto_flota"("id") ON DELETE SET NULL ON UPDATE CASCADE;
