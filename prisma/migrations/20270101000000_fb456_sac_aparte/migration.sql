-- FB-456: el SAC liquidado aparte es otro «mes» de sueldos (DIC26 SAC) junto al mensual. Aditiva: columna con valor
-- por defecto MENSUAL (todo lo existente queda igual) y el índice único pasa a incluir el tipo (no se pierde ningún dato).
-- DropIndex
DROP INDEX "periodos_sueldo_razon_social_id_periodo_key";

-- AlterTable
ALTER TABLE "periodos_sueldo" ADD COLUMN     "tipo" TEXT NOT NULL DEFAULT 'MENSUAL';

-- CreateIndex
CREATE UNIQUE INDEX "periodos_sueldo_razon_social_id_periodo_tipo_key" ON "periodos_sueldo"("razon_social_id", "periodo", "tipo");

