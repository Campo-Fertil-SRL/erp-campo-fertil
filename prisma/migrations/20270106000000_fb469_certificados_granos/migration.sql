-- FB-469: certificación de granos en ARCA (WSLPG): datos de la razón social y certificados emitidos. Aditiva.
-- AlterTable
ALTER TABLE "razones_sociales" ADD COLUMN     "actividad_cg" INTEGER,
ADD COLUMN     "iibb_cg" TEXT,
ADD COLUMN     "pto_emision_cg" INTEGER;

-- CreateTable
CREATE TABLE "certificados_granos" (
    "id" SERIAL NOT NULL,
    "razon_social_id" INTEGER NOT NULL,
    "cuit_depositario" TEXT NOT NULL,
    "ambiente" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "pto_emision" INTEGER NOT NULL,
    "nro_orden" INTEGER NOT NULL,
    "coe" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'ENVIANDO',
    "cuit_depositante" TEXT,
    "cod_grano" INTEGER NOT NULL,
    "campania" INTEGER NOT NULL,
    "kg" INTEGER,
    "coe_origen" TEXT,
    "datos" JSONB NOT NULL,
    "resultado" JSONB,
    "error" TEXT,
    "calidad_en" TIMESTAMP(3),
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certificados_granos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "certificados_granos_coe_idx" ON "certificados_granos"("coe");

-- CreateIndex
CREATE UNIQUE INDEX "certificados_granos_cuit_depositario_ambiente_pto_emision_n_key" ON "certificados_granos"("cuit_depositario", "ambiente", "pto_emision", "nro_orden");

