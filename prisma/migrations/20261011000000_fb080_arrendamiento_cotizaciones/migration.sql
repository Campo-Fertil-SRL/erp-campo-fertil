-- FB-080: arrendamiento del campo (forma, moneda, valor por ha, grano), pagos del arrendamiento y cotizaciones diarias.
-- Aditiva: no borra ni cambia datos existentes (solo completa la forma nueva desde la modalidad vieja cuando es equivalente).


-- AlterTable
ALTER TABLE "campos" ADD COLUMN     "arrendamiento_forma" TEXT,
ADD COLUMN     "arrendamiento_grano" TEXT,
ADD COLUMN     "arrendamiento_moneda" TEXT,
ADD COLUMN     "arrendamiento_valor_ha" DECIMAL(16,4);

-- CreateTable
CREATE TABLE "pagos_arrendamiento" (
    "id" SERIAL NOT NULL,
    "campo_id" INTEGER NOT NULL,
    "ciclo" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "forma" TEXT NOT NULL,
    "cantidad" DECIMAL(16,4) NOT NULL,
    "moneda" TEXT,
    "grano" TEXT,
    "precio_unitario" DECIMAL(16,4),
    "cotizacion_dolar" DECIMAL(16,4) NOT NULL,
    "importe_ars" DECIMAL(16,2) NOT NULL,
    "importe_usd" DECIMAL(16,2) NOT NULL,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_arrendamiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cotizaciones" (
    "id" SERIAL NOT NULL,
    "tipo" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" DECIMAL(16,4) NOT NULL,
    "fuente" TEXT NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cotizaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pagos_arrendamiento_campo_id_ciclo_idx" ON "pagos_arrendamiento"("campo_id", "ciclo");

-- CreateIndex
CREATE UNIQUE INDEX "cotizaciones_tipo_fecha_key" ON "cotizaciones"("tipo", "fecha");

-- AddForeignKey
ALTER TABLE "pagos_arrendamiento" ADD CONSTRAINT "pagos_arrendamiento_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Equivalencias con la modalidad anterior (las demás quedan para completar en la ficha)
UPDATE "campos" SET "arrendamiento_forma" = 'MONTO_HA', "arrendamiento_moneda" = 'USD', "arrendamiento_valor_ha" = "alquiler_monto"
  WHERE "alquiler_modalidad" = 'USD_HA' AND "alquiler_monto" IS NOT NULL AND "arrendamiento_forma" IS NULL;
UPDATE "campos" SET "arrendamiento_forma" = 'MONTO_HA', "arrendamiento_moneda" = 'ARS', "arrendamiento_valor_ha" = "alquiler_monto"
  WHERE "alquiler_modalidad" = 'ARS_HA' AND "alquiler_monto" IS NOT NULL AND "arrendamiento_forma" IS NULL;
UPDATE "campos" SET "arrendamiento_forma" = 'GRANO_HA', "arrendamiento_grano" = 'SOJA', "arrendamiento_valor_ha" = "alquiler_monto"
  WHERE "alquiler_modalidad" = 'QQ_SOJA_HA' AND "alquiler_monto" IS NOT NULL AND "arrendamiento_forma" IS NULL;
