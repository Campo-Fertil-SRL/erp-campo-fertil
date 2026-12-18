-- FB-448: pagos y adelantos de sueldo sin caja (la columna pasa a admitir vacío; no pierde datos)
-- AlterTable
ALTER TABLE "adelantos_sueldo" ALTER COLUMN "cuenta_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "pagos_sueldo" ALTER COLUMN "cuenta_id" DROP NOT NULL;

