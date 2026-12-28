-- FB-459: ajuste por redondeo del total a cobrar de la liquidación del comprador. Aditiva (vacía en las existentes).
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "ajuste_redondeo" DECIMAL(14,2);
