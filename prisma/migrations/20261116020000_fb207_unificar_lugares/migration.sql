-- AlterTable
ALTER TABLE "lugares" ADD COLUMN     "unificado_en_id" INTEGER;

-- AddForeignKey
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_unificado_en_id_fkey" FOREIGN KEY ("unificado_en_id") REFERENCES "lugares"("id") ON DELETE SET NULL ON UPDATE CASCADE;

