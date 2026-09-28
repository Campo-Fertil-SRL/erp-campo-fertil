-- FB-052/FB-053: lote de la mercadería propia en el viaje y cliente «propia empresa». Aditiva: columnas nuevas; no se pierde nada.
-- AlterTable
ALTER TABLE "clientes" ADD COLUMN     "interno" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "lote_id" INTEGER;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- La propia empresa (Campo Fértil SRL) queda marcada: sus viajes no se facturan (movimiento interno)
UPDATE "clientes" SET "interno" = true WHERE lower("razon_social") ~ '^\s*campo\s+f(e|é|É)rtil';

-- Viajes de mercadería propia ya vinculados a una cosecha: se completa el lote desde la cosecha
UPDATE "viajes" v SET "lote_id" = s."lote_id"
FROM "cosechas" c JOIN "siembras" s ON s."id" = c."siembra_id"
WHERE v."cosecha_id" = c."id" AND v."lote_id" IS NULL;
