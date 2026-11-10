-- FB-163: servicio de inhibidor de olor en los ingresos a planta (aditiva: columnas nuevas, no modifica datos)
-- AlterTable
ALTER TABLE "ingresos_planta" ADD COLUMN     "precio_inhibidor" DECIMAL(12,4),
ADD COLUMN     "usd_inhibidor" DECIMAL(14,2) NOT NULL DEFAULT 0;


-- FB-165: los servicios del cereal propio (Campo Fértil) no se facturan: pasan a «propio, gasto del campo»
UPDATE "ingresos_planta" SET "estado_servicios" = 'INTERNO' WHERE "operacion" = 'PROPIO' AND "estado_servicios" = 'PENDIENTE';
