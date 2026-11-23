-- FB-271: insumos a mano por valor/ha o total, en pesos o dólares, con fecha de compra (dólar divisa). Aditiva.
-- AlterTable
ALTER TABLE "insumos_manuales_labor" ADD COLUMN     "dolar" DECIMAL(14,4),
ADD COLUMN     "fecha_compra" DATE,
ADD COLUMN     "importe_usd" DECIMAL(14,2),
ADD COLUMN     "moneda" TEXT,
ADD COLUMN     "por_ha" BOOLEAN,
ADD COLUMN     "valor" DECIMAL(14,2);

