-- FB-280: la liquidación del comprador guarda toneladas, precio por t, moneda y cotización (ingreso por la venta). Aditiva.
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "cotizacion" DECIMAL(14,4),
ADD COLUMN     "importe_bruto" DECIMAL(16,2),
ADD COLUMN     "importe_bruto_usd" DECIMAL(16,2),
ADD COLUMN     "moneda_precio" TEXT,
ADD COLUMN     "precio_tn" DECIMAL(14,2),
ADD COLUMN     "toneladas" DECIMAL(12,3);

