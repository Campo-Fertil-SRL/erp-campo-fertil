-- FB-419: adelantos y pagos de sueldo sobre el recibo o sobre el Plus (aditiva: los anteriores quedan como recibo / sin concepto)
-- AlterTable
ALTER TABLE "adelantos_sueldo" ADD COLUMN     "sobre" TEXT NOT NULL DEFAULT 'RECIBO';

-- AlterTable
ALTER TABLE "pagos_sueldo_items" ADD COLUMN     "concepto" TEXT;

