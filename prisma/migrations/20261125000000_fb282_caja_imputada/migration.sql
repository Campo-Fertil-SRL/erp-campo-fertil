-- FB-282: egresos de caja imputados a un adelanto de chofer o a un gasto de equipo. Aditiva.
-- AlterTable
ALTER TABLE "movimientos_tesoreria" ADD COLUMN     "adelanto_id" INTEGER,
ADD COLUMN     "gasto_flota_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_tesoreria_adelanto_id_key" ON "movimientos_tesoreria"("adelanto_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_tesoreria_gasto_flota_id_key" ON "movimientos_tesoreria"("gasto_flota_id");

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_adelanto_id_fkey" FOREIGN KEY ("adelanto_id") REFERENCES "adelantos_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_gasto_flota_id_fkey" FOREIGN KEY ("gasto_flota_id") REFERENCES "gastos_flota"("id") ON DELETE SET NULL ON UPDATE CASCADE;

