-- FB-364: sectores de sueldos (convenio del Plus por sector)
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "sector_id" INTEGER;
-- CreateTable
CREATE TABLE "sectores_sueldo" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "convenio_plus_id" INTEGER,
    "area" TEXT NOT NULL DEFAULT 'OTRO',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sectores_sueldo_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "sectores_sueldo_nombre_key" ON "sectores_sueldo"("nombre");
-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_sector_id_fkey" FOREIGN KEY ("sector_id") REFERENCES "sectores_sueldo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sectores_sueldo" ADD CONSTRAINT "sectores_sueldo_convenio_plus_id_fkey" FOREIGN KEY ("convenio_plus_id") REFERENCES "convenios_plus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
