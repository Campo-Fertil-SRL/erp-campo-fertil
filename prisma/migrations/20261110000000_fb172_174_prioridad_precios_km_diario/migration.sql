-- FB-172: prioridad de carga por unidad; estados (Taller, Cargado). FB-173: precios de planta con «desde» (historial). FB-174: km diarios del GPS.
-- Aditiva: columnas y tabla nuevas; el índice único de precios pasa a incluir la fecha (no borra datos).
-- DropIndex
DROP INDEX "precios_servicio_planta_servicio_cliente_id_key";

-- AlterTable
ALTER TABLE "precios_servicio_planta" ADD COLUMN     "desde" DATE NOT NULL DEFAULT '2000-01-01'::date;

-- AlterTable
ALTER TABLE "unidades" ADD COLUMN     "prioridad_carga" INTEGER;

-- CreateTable
CREATE TABLE "km_diarios_equipo" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "km" DECIMAL(10,2) NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "km_diarios_equipo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "km_diarios_equipo_equipo_id_fecha_key" ON "km_diarios_equipo"("equipo_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "precios_servicio_planta_servicio_cliente_id_desde_key" ON "precios_servicio_planta"("servicio", "cliente_id", "desde");

-- AddForeignKey
ALTER TABLE "km_diarios_equipo" ADD CONSTRAINT "km_diarios_equipo_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Estados de equipo (FB-172): «Mantenimiento» pasa a llamarse «Taller»; los que ya no pone el viaje quedan inactivos
-- (los equipos que estén en ellos se acomodan solos al abrir el tablero)
UPDATE "estados_equipo" SET "nombre" = 'Taller' WHERE "nombre" = 'Mantenimiento' AND NOT EXISTS (SELECT 1 FROM "estados_equipo" WHERE "nombre" = 'Taller');
INSERT INTO "estados_equipo" ("nombre", "color", "orden", "cuenta_parado", "activo") SELECT 'Cargado', 'purple', 25, false, true WHERE NOT EXISTS (SELECT 1 FROM "estados_equipo" WHERE "nombre" = 'Cargado');
UPDATE "estados_equipo" SET "activo" = false WHERE "nombre" IN ('Asignado', 'Cargando', 'Regresando');
