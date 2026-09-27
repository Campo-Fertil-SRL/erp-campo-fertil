-- FB-033: la tarifa del chofer es un MONTO por viaje; la comisión (% de la ficha) se aplica en la liquidación. Aditiva: columnas nuevas, los viajes anteriores no cambian.
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "importe_chofer" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tarifa_chofer_modalidad" TEXT,
ADD COLUMN     "tarifa_chofer_valor" DECIMAL(14,2);

