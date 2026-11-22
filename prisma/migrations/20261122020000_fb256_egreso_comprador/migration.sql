-- FB-256: a quién se entrega el egreso y a qué contrato va lo que sobra. Aditiva.
-- AlterTable
ALTER TABLE "egresos_planta" ADD COLUMN     "comprador_id" INTEGER,
ADD COLUMN     "contrato_excedente" TEXT;

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_comprador_id_fkey" FOREIGN KEY ("comprador_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

