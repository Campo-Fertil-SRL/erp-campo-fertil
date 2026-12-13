-- FB-401: producto del remito y N° de factura del proveedor en cada movimiento del acopio
ALTER TABLE "movimientos_acopio" ADD COLUMN     "factura" TEXT,
ADD COLUMN     "producto" TEXT;
-- Lo ya importado del PDF: la factura y el producto estaban en las observaciones («GAS OIL · fac. 61-2862 · …»)
UPDATE "movimientos_acopio" SET "factura" = substring("observaciones" from 'fac\. (\d{2}-\d{4})')
  WHERE "factura" IS NULL AND "observaciones" ~ 'fac\. \d{2}-\d{4}';
UPDATE "movimientos_acopio" SET "producto" = split_part("observaciones", ' · ', 1)
  WHERE "producto" IS NULL AND "tipo" = 'SALIDA' AND "comprobante" LIKE 'R %' AND "observaciones" IS NOT NULL;
