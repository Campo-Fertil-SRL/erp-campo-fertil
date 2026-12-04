-- FB-322: cisternas (acopios que se cargan desde otro acopio)
-- AlterTable
ALTER TABLE "acopios_combustible" ADD COLUMN     "tipo" TEXT NOT NULL DEFAULT 'TANQUE';

-- AlterTable
ALTER TABLE "movimientos_acopio" ADD COLUMN     "cisterna_id" INTEGER,
ADD COLUMN     "vinculado_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_acopio_vinculado_id_key" ON "movimientos_acopio"("vinculado_id");

