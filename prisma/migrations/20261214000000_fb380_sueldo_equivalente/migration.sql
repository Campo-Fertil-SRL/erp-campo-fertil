-- FB-380: sueldo equivalente al de otro empleado y neto cargado a mano; FB-381: convenio del sector a la ficha
-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "equivalente_a_id" INTEGER;
-- AlterTable
ALTER TABLE "sueldos_empleado" ADD COLUMN     "neto_manual" BOOLEAN NOT NULL DEFAULT false;
-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_equivalente_a_id_fkey" FOREIGN KEY ("equivalente_a_id") REFERENCES "empleados"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- FB-381: ya no se usan los sectores para el Plus: el que no tiene convenio propio toma el de su sector (queda en su ficha)
UPDATE "empleados" e SET "convenio_plus_id" = s."convenio_plus_id" FROM "sectores_sueldo" s WHERE e."sector_id" = s."id" AND e."convenio_plus_id" IS NULL AND s."convenio_plus_id" IS NOT NULL;
