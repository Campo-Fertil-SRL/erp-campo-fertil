-- FB-036: retorno previsto del viaje (origen y destino). Aditiva: columnas opcionales.
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "retorno_destino_id" INTEGER,
ADD COLUMN     "retorno_origen_id" INTEGER;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_retorno_origen_id_fkey" FOREIGN KEY ("retorno_origen_id") REFERENCES "lugares"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_retorno_destino_id_fkey" FOREIGN KEY ("retorno_destino_id") REFERENCES "lugares"("id") ON DELETE SET NULL ON UPDATE CASCADE;

