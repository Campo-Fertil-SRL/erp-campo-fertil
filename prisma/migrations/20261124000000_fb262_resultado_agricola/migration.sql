-- FB-262: criterio de reparto de los gastos de la campaña y cierre de campañas agrícolas (aditiva)
-- AlterTable
ALTER TABLE "gastos_agro_ciclo" ADD COLUMN     "criterio" TEXT NOT NULL DEFAULT 'HA_SEMBRADAS',
ADD COLUMN     "reparto_manual" JSONB;

-- CreateTable
CREATE TABLE "cierres_agricolas" (
    "id" SERIAL NOT NULL,
    "ciclo" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" INTEGER,
    "resumen" JSONB NOT NULL,
    "observaciones" TEXT,
    "reabierto_en" TIMESTAMP(3),
    "motivo_reapertura" TEXT,

    CONSTRAINT "cierres_agricolas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cierres_agricolas_ciclo_key" ON "cierres_agricolas"("ciclo");

