-- FB-437: fecha de pago del gasto agrícola en dólares (la cotización se actualiza hasta ese día)
-- AlterTable
ALTER TABLE "gastos_agricolas" ADD COLUMN     "cotizacion_hasta" DATE;

