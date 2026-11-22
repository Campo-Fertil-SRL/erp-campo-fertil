-- FB-247: stock de hacienda por campo (movimientos y conteos del encargado). Aditiva.
-- AlterTable
ALTER TABLE "partes_hacienda" ADD COLUMN     "conteo" JSONB,
ADD COLUMN     "conteo_revisado" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "movimientos_hacienda" (
    "id" SERIAL NOT NULL,
    "campo_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "cantidades" JSONB NOT NULL,
    "campo_destino_id" INTEGER,
    "origen" TEXT NOT NULL DEFAULT 'OFICINA',
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "movimientos_hacienda_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "movimientos_hacienda_campo_id_fecha_idx" ON "movimientos_hacienda"("campo_id", "fecha");

-- CreateIndex
CREATE INDEX "movimientos_hacienda_campo_destino_id_fecha_idx" ON "movimientos_hacienda"("campo_destino_id", "fecha");

-- AddForeignKey
ALTER TABLE "movimientos_hacienda" ADD CONSTRAINT "movimientos_hacienda_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_hacienda" ADD CONSTRAINT "movimientos_hacienda_campo_destino_id_fkey" FOREIGN KEY ("campo_destino_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

