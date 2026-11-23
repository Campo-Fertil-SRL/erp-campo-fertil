-- FB-274: gastos agrícolas en pesos o dólares (importe original y cotización del dólar divisa). Aditiva: los existentes quedan en pesos.
-- AlterTable
ALTER TABLE "gastos_agricolas" ADD COLUMN     "cotizacion" DECIMAL(14,4),
ADD COLUMN     "importe_original" DECIMAL(14,2),
ADD COLUMN     "importe_usd" DECIMAL(14,2),
ADD COLUMN     "moneda" TEXT NOT NULL DEFAULT 'ARS';

