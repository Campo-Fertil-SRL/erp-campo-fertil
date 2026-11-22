-- FB-249: contrato de cereal con precio fijo o a fijar. Aditiva (los existentes quedan «a fijar»).
-- AlterTable
ALTER TABLE "contratos_cereal" ADD COLUMN     "precio_fijo" BOOLEAN NOT NULL DEFAULT false;

