-- FB-239: parte diario de hacienda y encargado de cada campo (aditiva)
-- AlterTable
ALTER TABLE "campos" ADD COLUMN     "encargado_id" INTEGER;

-- CreateTable
CREATE TABLE "partes_hacienda" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "campo_id" INTEGER NOT NULL,
    "nacidos" INTEGER NOT NULL DEFAULT 0,
    "muertos" INTEGER NOT NULL DEFAULT 0,
    "enfermos" INTEGER NOT NULL DEFAULT 0,
    "faltantes" INTEGER NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partes_hacienda_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partes_hacienda_fecha_idx" ON "partes_hacienda"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "partes_hacienda_campo_id_fecha_key" ON "partes_hacienda"("campo_id", "fecha");

-- AddForeignKey
ALTER TABLE "campos" ADD CONSTRAINT "campos_encargado_id_fkey" FOREIGN KEY ("encargado_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partes_hacienda" ADD CONSTRAINT "partes_hacienda_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

