-- FB-309: órdenes de carga (Turnos / cupos) y viajes «a completar» (aditiva)
-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "a_completar" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ordenes_carga" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "campo_id" INTEGER NOT NULL,
    "contratista" TEXT,
    "producto_id" INTEGER NOT NULL,
    "tipo_transporte" TEXT NOT NULL,
    "unidad_id" INTEGER,
    "chofer_id" INTEGER,
    "transportista_id" INTEGER,
    "chofer_texto" TEXT,
    "patente" TEXT,
    "tipo_equipo" TEXT NOT NULL,
    "destino_id" INTEGER NOT NULL,
    "hora" TEXT,
    "turno" INTEGER,
    "kilos_origen" DECIMAL(14,2),
    "viaje_id" INTEGER,
    "observaciones" TEXT,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ordenes_carga_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ordenes_carga_numero_key" ON "ordenes_carga"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "ordenes_carga_viaje_id_key" ON "ordenes_carga"("viaje_id");

-- CreateIndex
CREATE INDEX "ordenes_carga_fecha_idx" ON "ordenes_carga"("fecha");

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "unidades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_transportista_id_fkey" FOREIGN KEY ("transportista_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_destino_id_fkey" FOREIGN KEY ("destino_id") REFERENCES "lugares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_carga" ADD CONSTRAINT "ordenes_carga_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

