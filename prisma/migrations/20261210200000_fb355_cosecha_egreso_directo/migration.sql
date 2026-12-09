-- FB-355: egresos directos de cereal propio con campo, lote y campaña (generan la cosecha). Columnas nuevas.
-- AlterTable
ALTER TABLE "cosechas" ADD COLUMN     "egreso_planta_id" INTEGER;

-- AlterTable
ALTER TABLE "egresos_planta" ADD COLUMN     "campania_id" INTEGER,
ADD COLUMN     "campo_id" INTEGER,
ADD COLUMN     "lote_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "cosechas_egreso_planta_id_key" ON "cosechas"("egreso_planta_id");

-- AddForeignKey
ALTER TABLE "cosechas" ADD CONSTRAINT "cosechas_egreso_planta_id_fkey" FOREIGN KEY ("egreso_planta_id") REFERENCES "egresos_planta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- FB-355: las cosechas salen solo de ingresos a planta o egresos directos. Las cargadas a mano (sin ingreso ni egreso)
-- pasan a inactivas: no cuentan en los resultados y quedan en el historial (no se borra nada).
UPDATE "cosechas"
SET "activo" = false,
    "observaciones" = TRIM(BOTH ' ·' FROM COALESCE("observaciones", '') || ' · Desactivada: cargada a mano (las cosechas salen de los ingresos y egresos de planta)')
WHERE "activo" = true AND "ingreso_planta_id" IS NULL AND "egreso_planta_id" IS NULL;
