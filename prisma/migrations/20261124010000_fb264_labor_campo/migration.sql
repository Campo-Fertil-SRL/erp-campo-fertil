-- FB-264: la labor se carga por campo (obligatorio en la app) y el lote pasa a ser opcional. Aditiva: no borra nada;
-- las labores existentes quedan con el campo de su lote.
-- DropForeignKey
ALTER TABLE "labores" DROP CONSTRAINT "labores_lote_id_fkey";

-- AlterTable
ALTER TABLE "labores" ADD COLUMN     "campo_id" INTEGER,
ALTER COLUMN "lote_id" DROP NOT NULL;

-- Las labores ya cargadas quedan con el campo de su lote
UPDATE "labores" l SET "campo_id" = lo."campo_id" FROM "lotes" lo WHERE lo."id" = l."lote_id" AND l."campo_id" IS NULL;

-- CreateIndex
CREATE INDEX "labores_campo_id_idx" ON "labores"("campo_id");

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

