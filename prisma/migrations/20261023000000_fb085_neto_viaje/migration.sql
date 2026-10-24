-- FB-085: neto de la mercadería propia por viaje (% de merma y toneladas netas). Aditiva: no borra ni cambia datos.
-- IF NOT EXISTS: una base de prueba pudo tener estas columnas de la versión en pausa (rama fb085-neto-viaje).
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "merma_porcentaje" DECIMAL(7,4),
ADD COLUMN IF NOT EXISTS "toneladas_netas" DECIMAL(12,4);
