
-- AlterTable
ALTER TABLE "productos_carga" ADD COLUMN     "humedad_base" DECIMAL(5,2);

-- CreateTable
CREATE TABLE "silos_planta" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "capacidad_kg" INTEGER,
    "producto_id" INTEGER,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "silos_planta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "precios_servicio_planta" (
    "id" SERIAL NOT NULL,
    "servicio" TEXT NOT NULL,
    "cliente_id" INTEGER,
    "precio_usd" DECIMAL(12,4) NOT NULL,
    "usuario_id" INTEGER,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "precios_servicio_planta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingresos_planta" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "fecha_carta_porte" DATE,
    "localidad" TEXT,
    "romaneo" TEXT,
    "carta_porte" TEXT,
    "ctg" TEXT,
    "producto_id" INTEGER NOT NULL,
    "productor_id" INTEGER NOT NULL,
    "operacion" TEXT NOT NULL,
    "campo_id" INTEGER,
    "campo_texto" TEXT,
    "lote_id" INTEGER,
    "campania_id" INTEGER,
    "viaje_id" INTEGER,
    "transporte" TEXT,
    "chofer" TEXT,
    "patente" TEXT,
    "directo" BOOLEAN NOT NULL DEFAULT false,
    "kg_declarado" INTEGER,
    "kg_con_merma_declarado" INTEGER,
    "merma_declarada" INTEGER,
    "kg_sin_merma" INTEGER NOT NULL,
    "merma_kg" INTEGER NOT NULL DEFAULT 0,
    "kg_con_merma" INTEGER NOT NULL,
    "humedad" DECIMAL(5,2),
    "humedad_final" DECIMAL(5,2),
    "puntos" DECIMAL(5,2),
    "ph" DECIMAL(6,2),
    "factor" DECIMAL(6,3),
    "silo_id" INTEGER,
    "observaciones" TEXT,
    "precio_paritaria" DECIMAL(12,4),
    "precio_secado" DECIMAL(12,4),
    "precio_fumigacion" DECIMAL(12,4),
    "usd_paritaria" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "usd_secado" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "usd_fumigacion" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tipo_cambio" DECIMAL(12,4),
    "neto_servicios" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva_servicios" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_servicios" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estado_servicios" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "factura_id" INTEGER,
    "numero_factura" TEXT,
    "obs_servicios" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ingresos_planta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "silos_planta_nombre_key" ON "silos_planta"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "precios_servicio_planta_servicio_cliente_id_key" ON "precios_servicio_planta"("servicio", "cliente_id");

-- CreateIndex
CREATE UNIQUE INDEX "ingresos_planta_numero_key" ON "ingresos_planta"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "ingresos_planta_viaje_id_key" ON "ingresos_planta"("viaje_id");

-- CreateIndex
CREATE INDEX "ingresos_planta_fecha_idx" ON "ingresos_planta"("fecha");

-- CreateIndex
CREATE INDEX "ingresos_planta_productor_id_fecha_idx" ON "ingresos_planta"("productor_id", "fecha");

-- CreateIndex
CREATE INDEX "ingresos_planta_producto_id_silo_id_idx" ON "ingresos_planta"("producto_id", "silo_id");

-- AddForeignKey
ALTER TABLE "silos_planta" ADD CONSTRAINT "silos_planta_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "precios_servicio_planta" ADD CONSTRAINT "precios_servicio_planta_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_productor_id_fkey" FOREIGN KEY ("productor_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_silo_id_fkey" FOREIGN KEY ("silo_id") REFERENCES "silos_planta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_planta" ADD CONSTRAINT "ingresos_planta_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "comprobantes_clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

