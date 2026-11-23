-- FB-270: servicio de la labor por valor/ha en pesos o dólares con fecha de compra (dólar divisa). Aditiva.
-- AlterTable
ALTER TABLE "labores" ADD COLUMN     "costo_servicio_usd" DECIMAL(14,2),
ADD COLUMN     "dolar_precio" DECIMAL(14,4),
ADD COLUMN     "fecha_precio" DATE,
ADD COLUMN     "moneda_precio" TEXT,
ADD COLUMN     "precio_ha" DECIMAL(14,2);

