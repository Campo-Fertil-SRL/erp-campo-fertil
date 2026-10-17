-- FB-085: neto de la mercadería propia por viaje (% de merma y toneladas netas). Aditiva: no borra ni cambia datos.
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "merma_porcentaje" DECIMAL(7,4),
ADD COLUMN     "toneladas_netas" DECIMAL(12,4);

