-- FB-008: equipos completos (tractor + acoplado), toneladas en destino, tarifas por viaje, mercadería propia,
-- campañas por producto y sueldo fijo de choferes. Solo agrega columnas y tablas (no borra datos).
-- DropForeignKey
ALTER TABLE "lugares" DROP CONSTRAINT "lugares_zona_id_fkey";

-- AlterTable
ALTER TABLE "campanias" ADD COLUMN     "ciclo" TEXT,
ADD COLUMN     "cultivo_id" INTEGER;

-- AlterTable
ALTER TABLE "choferes" ADD COLUMN     "sueldo_fijo" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "liquidaciones" ADD COLUMN     "sueldo" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "lugares" ALTER COLUMN "zona_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "campo_id" INTEGER,
ADD COLUMN     "fletero_importe" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "fletero_modalidad" TEXT,
ADD COLUMN     "fletero_valor" DECIMAL(14,2),
ADD COLUMN     "mercaderia_propia" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "toneladas_destino" DECIMAL(10,3),
ADD COLUMN     "unidad_id" INTEGER;

-- CreateTable
CREATE TABLE "unidades" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "camion_id" INTEGER NOT NULL,
    "acoplado_id" INTEGER,
    "chofer_id" INTEGER,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "unidades_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "unidades_nombre_key" ON "unidades"("nombre");

-- AddForeignKey
ALTER TABLE "campanias" ADD CONSTRAINT "campanias_cultivo_id_fkey" FOREIGN KEY ("cultivo_id") REFERENCES "cultivos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unidades" ADD CONSTRAINT "unidades_camion_id_fkey" FOREIGN KEY ("camion_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unidades" ADD CONSTRAINT "unidades_acoplado_id_fkey" FOREIGN KEY ("acoplado_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unidades" ADD CONSTRAINT "unidades_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "zonas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "unidades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Datos existentes (no se pierde nada): en los viajes con flete contratado, el importe cargado era lo
-- que se le paga al fletero. Pasa a la tarifa del fletero; la facturación al cliente queda en 0 hasta cargarla.
UPDATE "viajes"
SET "fletero_importe" = "importe", "fletero_valor" = "tarifa_valor", "fletero_modalidad" = "tarifa_modalidad",
    "importe" = 0, "tarifa_valor" = NULL, "tarifa_modalidad" = NULL, "tarifa_id" = NULL
WHERE "tipo_transporte" = 'CONTRATADO' AND "fletero_importe" = 0;

-- Campañas existentes (ej. "2026/2027"): su ciclo es el propio nombre. Siguen siendo campañas generales del ciclo.
UPDATE "campanias" SET "ciclo" = "nombre" WHERE "ciclo" IS NULL AND "nombre" ~ '^[0-9]{4}/[0-9]{4}$';
