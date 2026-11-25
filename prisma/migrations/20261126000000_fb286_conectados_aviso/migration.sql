-- FB-286: última actividad de cada sesión y aviso de actualización
-- AlterTable
ALTER TABLE "sesiones" ADD COLUMN     "ultima_actividad" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "avisos_actualizacion" (
    "id" SERIAL NOT NULL,
    "mensaje" TEXT NOT NULL,
    "hora" TIMESTAMP(3) NOT NULL,
    "cerrar_sesiones" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "cancelado" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "avisos_actualizacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "avisos_actualizacion_hora_idx" ON "avisos_actualizacion"("hora");

