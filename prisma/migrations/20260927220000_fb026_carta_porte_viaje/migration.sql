-- FB-026: N° de CTG (carta de porte) o de remito en el viaje. Aditiva: solo agrega una columna opcional.
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "carta_porte" TEXT;

-- CreateIndex
CREATE INDEX "viajes_carta_porte_idx" ON "viajes"("carta_porte");

