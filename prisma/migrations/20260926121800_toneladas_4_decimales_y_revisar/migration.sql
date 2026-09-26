-- FB-011: toneladas con hasta 4 decimales (antes 3) y marca "revisar" en clientes, lugares y productos creados rápido desde un viaje.
-- Solo amplía columnas y agrega columnas con valor por defecto: no se pierde ningún dato.
-- AlterTable
ALTER TABLE "clientes" ADD COLUMN     "revisar" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "liquidacion_items" ALTER COLUMN "toneladas" SET DATA TYPE DECIMAL(14,4);

-- AlterTable
ALTER TABLE "liquidaciones" ALTER COLUMN "toneladas" SET DATA TYPE DECIMAL(14,4);

-- AlterTable
ALTER TABLE "lugares" ADD COLUMN     "revisar" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "productos_carga" ADD COLUMN     "revisar" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "viajes" ALTER COLUMN "toneladas" SET DATA TYPE DECIMAL(12,4),
ALTER COLUMN "toneladas_destino" SET DATA TYPE DECIMAL(12,4);

