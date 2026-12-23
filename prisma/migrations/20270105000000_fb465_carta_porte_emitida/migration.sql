-- FB-465: emitir y confirmar cartas de porte en ARCA desde el ERP. Aditiva (tabla nueva y columnas vacías).
-- AlterTable
ALTER TABLE "ingresos_planta" ADD COLUMN     "cpe_arribo_en" TIMESTAMP(3),
ADD COLUMN     "cpe_bruto_descarga" INTEGER,
ADD COLUMN     "cpe_definitiva_en" TIMESTAMP(3),
ADD COLUMN     "cpe_tara_descarga" INTEGER;

-- AlterTable
ALTER TABLE "razones_sociales" ADD COLUMN     "sucursal_cpe" INTEGER;

-- CreateTable
CREATE TABLE "cartas_porte" (
    "id" SERIAL NOT NULL,
    "razon_social_id" INTEGER NOT NULL,
    "cuit_solicitante" TEXT NOT NULL,
    "ambiente" TEXT NOT NULL,
    "tipo_cpe" INTEGER NOT NULL DEFAULT 74,
    "sucursal" INTEGER NOT NULL,
    "nro_orden" INTEGER NOT NULL,
    "ctg" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'ENVIANDO',
    "origen" TEXT NOT NULL,
    "egreso_id" INTEGER,
    "ingreso_id" INTEGER,
    "datos" JSONB NOT NULL,
    "error" TEXT,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cartas_porte_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cartas_porte_egreso_id_idx" ON "cartas_porte"("egreso_id");

-- CreateIndex
CREATE INDEX "cartas_porte_ingreso_id_idx" ON "cartas_porte"("ingreso_id");

-- CreateIndex
CREATE INDEX "cartas_porte_ctg_idx" ON "cartas_porte"("ctg");

-- CreateIndex
CREATE UNIQUE INDEX "cartas_porte_cuit_solicitante_ambiente_tipo_cpe_sucursal_nr_key" ON "cartas_porte"("cuit_solicitante", "ambiente", "tipo_cpe", "sucursal", "nro_orden");

