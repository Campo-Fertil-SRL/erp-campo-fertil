-- FB-319: cajas y bancos que ve cada usuario (vacío = todas)
-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "cuentas_tesoreria" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

