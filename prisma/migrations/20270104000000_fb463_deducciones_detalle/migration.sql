-- FB-463: varias deducciones en la liquidación del comprador (cada una con su concepto e importe). Aditiva.
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "deducciones_detalle" JSONB;
