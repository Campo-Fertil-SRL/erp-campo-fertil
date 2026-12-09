-- FB-357: tipo de la entrega a terceros (venta, canje o pesificación). Columna nueva.
-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "tipo_entrega" TEXT;

