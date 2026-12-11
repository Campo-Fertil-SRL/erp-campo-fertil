-- FB-371: orden de los convenios del Plus
-- AlterTable
ALTER TABLE "convenios_plus" ADD COLUMN     "orden" INTEGER NOT NULL DEFAULT 0;
-- Orden pedido: Comercio, URGARA, UATRE (si existen con esos nombres); el resto, después
UPDATE "convenios_plus" SET "orden" = CASE upper(trim("nombre")) WHEN 'COM' THEN 1 WHEN 'COMERCIO' THEN 1 WHEN 'URGARA' THEN 2 WHEN 'UATRE' THEN 3 ELSE 10 END;
