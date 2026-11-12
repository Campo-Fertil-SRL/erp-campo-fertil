-- FB-178/179: contratos de arrendamiento por campo (varios por campo: arrendadores, usos y razones sociales) y
-- razones sociales. Aditiva: no borra ni cambia datos; el arrendamiento cargado en cada campo pasa a un contrato.

-- AlterTable
ALTER TABLE "gastos_agricolas" ADD COLUMN     "razon_social_id" INTEGER;

-- AlterTable
ALTER TABLE "gastos_agro_ciclo" ADD COLUMN     "razon_social_id" INTEGER;

-- AlterTable
ALTER TABLE "pagos_arrendamiento" ADD COLUMN     "contrato_id" INTEGER;

-- CreateTable
CREATE TABLE "contratos_arrendamiento" (
    "id" SERIAL NOT NULL,
    "campo_id" INTEGER NOT NULL,
    "razon_social_id" INTEGER,
    "arrendador" TEXT,
    "uso" TEXT NOT NULL DEFAULT 'TODOS',
    "hectareas" DECIMAL(12,2),
    "forma" TEXT NOT NULL,
    "moneda" TEXT,
    "grano" TEXT,
    "valor_ha" DECIMAL(16,4) NOT NULL,
    "referencia" TEXT,
    "inicio" DATE,
    "vencimiento" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contratos_arrendamiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "razones_sociales" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "cuit" TEXT,
    "predeterminada" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "razones_sociales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contratos_arrendamiento_campo_id_idx" ON "contratos_arrendamiento"("campo_id");

-- CreateIndex
CREATE UNIQUE INDEX "razones_sociales_nombre_key" ON "razones_sociales"("nombre");

-- AddForeignKey
ALTER TABLE "pagos_arrendamiento" ADD CONSTRAINT "pagos_arrendamiento_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contratos_arrendamiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agro_ciclo" ADD CONSTRAINT "gastos_agro_ciclo_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos_arrendamiento" ADD CONSTRAINT "contratos_arrendamiento_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos_arrendamiento" ADD CONSTRAINT "contratos_arrendamiento_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Razón social predeterminada: todo lo cargado hasta hoy es de ella
INSERT INTO "razones_sociales" ("nombre", "predeterminada") VALUES ('Campo Fértil SRL', true) ON CONFLICT ("nombre") DO NOTHING;

-- El arrendamiento de cada campo (FB-080) pasa a un contrato «campo entero» con los mismos datos
INSERT INTO "contratos_arrendamiento" ("campo_id", "arrendador", "uso", "forma", "moneda", "grano", "valor_ha", "referencia", "inicio", "vencimiento")
SELECT c."id", CASE WHEN c."tenencia" = 'ALQUILADO' THEN c."propietario" END, 'TODOS', c."arrendamiento_forma",
       CASE WHEN c."arrendamiento_forma" = 'MONTO_HA' THEN c."arrendamiento_moneda" END,
       CASE WHEN c."arrendamiento_forma" = 'GRANO_HA' THEN c."arrendamiento_grano" END,
       c."arrendamiento_valor_ha", c."contrato", c."inicio_contrato", c."vencimiento_contrato"
FROM "campos" c
WHERE c."arrendamiento_forma" IS NOT NULL AND c."arrendamiento_valor_ha" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "contratos_arrendamiento" x WHERE x."campo_id" = c."id");

-- Los pagos ya registrados quedan en el contrato de su campo
UPDATE "pagos_arrendamiento" p SET "contrato_id" = x."id"
FROM "contratos_arrendamiento" x WHERE x."campo_id" = p."campo_id" AND p."contrato_id" IS NULL;
