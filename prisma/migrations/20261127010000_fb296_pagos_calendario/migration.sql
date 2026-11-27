-- FB-296: importe, moneda y pagado en los eventos del calendario. Columnas nuevas; no modifica datos.
-- AlterTable
ALTER TABLE "eventos_calendario" ADD COLUMN     "importe" DECIMAL(16,2),
ADD COLUMN     "moneda" TEXT NOT NULL DEFAULT 'ARS',
ADD COLUMN     "pagado" BOOLEAN NOT NULL DEFAULT false;

