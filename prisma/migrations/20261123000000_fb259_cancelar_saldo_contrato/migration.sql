-- FB-259: cancelar el saldo de un contrato de venta. Aditiva.
-- AlterTable
ALTER TABLE "contratos_cereal" ADD COLUMN     "fecha_cancelacion" DATE,
ADD COLUMN     "motivo_cancelacion" TEXT,
ADD COLUMN     "toneladas_canceladas" DECIMAL(12,3);

