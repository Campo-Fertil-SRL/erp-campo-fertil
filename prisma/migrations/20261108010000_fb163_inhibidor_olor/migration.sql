-- FB-163: servicio de inhibidor de olor en los ingresos a planta (aditiva: columnas nuevas, no modifica datos)
-- AlterTable
ALTER TABLE "ingresos_planta" ADD COLUMN     "precio_inhibidor" DECIMAL(12,4),
ADD COLUMN     "usd_inhibidor" DECIMAL(14,2) NOT NULL DEFAULT 0;

