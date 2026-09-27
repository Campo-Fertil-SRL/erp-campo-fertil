-- FB-017: ingenieros agrónomos por campo (y en reglas/comisiones agrícolas), hectáreas con ganado por lote, superficies opcionales
-- para importar con datos incompletos y marca 'revisar'. Solo agrega columnas/tabla y quita NOT NULL: no modifica datos.

-- AlterTable
ALTER TABLE "campos" ADD COLUMN     "agronomo_id" INTEGER,
ADD COLUMN     "revisar" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "superficie_total" DROP NOT NULL;

-- AlterTable
ALTER TABLE "comisiones_agricolas" ADD COLUMN     "agronomo_id" INTEGER;

-- AlterTable
ALTER TABLE "lotes" ADD COLUMN     "ha_ganaderas" DECIMAL(12,2),
ADD COLUMN     "revisar" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "superficie" DROP NOT NULL;

-- AlterTable
ALTER TABLE "reglas_comision_agricola" ADD COLUMN     "agronomo_id" INTEGER;

-- CreateTable
CREATE TABLE "agronomos" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "matricula" TEXT,
    "telefono" TEXT,
    "email" TEXT,
    "observaciones" TEXT,
    "revisar" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agronomos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agronomos_nombre_key" ON "agronomos"("nombre");

-- AddForeignKey
ALTER TABLE "campos" ADD CONSTRAINT "campos_agronomo_id_fkey" FOREIGN KEY ("agronomo_id") REFERENCES "agronomos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_agricola" ADD CONSTRAINT "reglas_comision_agricola_agronomo_id_fkey" FOREIGN KEY ("agronomo_id") REFERENCES "agronomos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comisiones_agricolas" ADD CONSTRAINT "comisiones_agricolas_agronomo_id_fkey" FOREIGN KEY ("agronomo_id") REFERENCES "agronomos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

