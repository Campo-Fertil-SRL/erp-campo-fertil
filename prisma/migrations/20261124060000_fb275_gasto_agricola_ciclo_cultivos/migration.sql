-- FB-275: el gasto agrícola se carga por ciclo (ej. 2026/2027) con uno o varios cultivos. Aditiva: los existentes
-- quedan con el ciclo y el cultivo de su campaña.
-- DropForeignKey
ALTER TABLE "gastos_agricolas" DROP CONSTRAINT "gastos_agricolas_campania_id_fkey";

-- AlterTable
ALTER TABLE "gastos_agricolas" ADD COLUMN     "ciclo" TEXT,
ADD COLUMN     "cultivo_ids" JSONB,
ALTER COLUMN "campania_id" DROP NOT NULL;

-- Los gastos ya cargados quedan con el ciclo de su campaña (y su cultivo, si la campaña es de uno)
UPDATE "gastos_agricolas" g SET "ciclo" = COALESCE(c."ciclo", substring(c."nombre" from '\d{4}/\d{4}')), "cultivo_ids" = CASE WHEN c."cultivo_id" IS NULL THEN NULL ELSE jsonb_build_array(c."cultivo_id") END
FROM "campanias" c WHERE c."id" = g."campania_id" AND g."ciclo" IS NULL;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

