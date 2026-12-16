-- FB-430: servicios de los compradores: dólar y fecha de la factura (aditiva)
-- AlterTable
ALTER TABLE "servicios_egreso" ADD COLUMN     "cotizacion" DECIMAL(14,4),
ADD COLUMN     "fecha_factura" DATE;

