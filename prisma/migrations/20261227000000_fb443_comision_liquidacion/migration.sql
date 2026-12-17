-- FB-443: comisión del comprador en la liquidación; el factor por t con más decimales (se amplía, no pierde datos)
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "comision_base" DECIMAL(14,4),
ADD COLUMN     "comision_pct" DECIMAL(6,3),
ADD COLUMN     "desc_comercial_tn" DECIMAL(16,4),
ALTER COLUMN "factor_tn" SET DATA TYPE DECIMAL(16,4);

