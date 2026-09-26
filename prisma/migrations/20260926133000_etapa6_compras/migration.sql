-- AlterTable
ALTER TABLE "articulos" ADD COLUMN     "medida" TEXT;

-- AlterTable
ALTER TABLE "cubiertas" ADD COLUMN     "articulo_id" INTEGER,
ADD COLUMN     "recepcion_id" INTEGER;

-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "recepcion_id" INTEGER,
ADD COLUMN     "transferencia_id" TEXT;

-- CreateTable
CREATE TABLE "ordenes_compra" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "proveedor_id" INTEGER,
    "deposito_id" INTEGER NOT NULL,
    "centro_costo" TEXT,
    "equipo_id" INTEGER,
    "campo_id" INTEGER,
    "fecha_entrega" DATE,
    "condicion_pago" TEXT,
    "observaciones" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "creado_por_id" INTEGER,
    "aprobado_por_id" INTEGER,
    "aprobado_en" TIMESTAMP(3),
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ordenes_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items_orden_compra" (
    "id" SERIAL NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "articulo_id" INTEGER NOT NULL,
    "detalle" TEXT,
    "cantidad" DECIMAL(14,3) NOT NULL,
    "precio_unitario" DECIMAL(16,4) NOT NULL,
    "alicuota_iva" DECIMAL(5,2) NOT NULL DEFAULT 21,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "cantidad_recibida" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "items_orden_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recepciones" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "deposito_id" INTEGER NOT NULL,
    "remito" TEXT,
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recepciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recepciones_items" (
    "id" SERIAL NOT NULL,
    "recepcion_id" INTEGER NOT NULL,
    "item_orden_id" INTEGER NOT NULL,
    "cantidad" DECIMAL(14,3) NOT NULL,
    "costo_unitario" DECIMAL(16,4) NOT NULL,

    CONSTRAINT "recepciones_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_ordenes_compra" (
    "id" SERIAL NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "desde" TEXT,
    "hacia" TEXT NOT NULL,
    "observacion" TEXT,
    "usuario_id" INTEGER,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_ordenes_compra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ordenes_compra_numero_key" ON "ordenes_compra"("numero");

-- CreateIndex
CREATE INDEX "ordenes_compra_estado_idx" ON "ordenes_compra"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "recepciones_numero_key" ON "recepciones"("numero");

-- CreateIndex
CREATE INDEX "movimientos_stock_recepcion_id_idx" ON "movimientos_stock"("recepcion_id");

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "recepciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cubiertas" ADD CONSTRAINT "cubiertas_articulo_id_fkey" FOREIGN KEY ("articulo_id") REFERENCES "articulos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cubiertas" ADD CONSTRAINT "cubiertas_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "recepciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_deposito_id_fkey" FOREIGN KEY ("deposito_id") REFERENCES "depositos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_orden_compra" ADD CONSTRAINT "items_orden_compra_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_compra"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_orden_compra" ADD CONSTRAINT "items_orden_compra_articulo_id_fkey" FOREIGN KEY ("articulo_id") REFERENCES "articulos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones" ADD CONSTRAINT "recepciones_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones" ADD CONSTRAINT "recepciones_deposito_id_fkey" FOREIGN KEY ("deposito_id") REFERENCES "depositos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones_items" ADD CONSTRAINT "recepciones_items_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "recepciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones_items" ADD CONSTRAINT "recepciones_items_item_orden_id_fkey" FOREIGN KEY ("item_orden_id") REFERENCES "items_orden_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_ordenes_compra" ADD CONSTRAINT "historial_ordenes_compra_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_compra"("id") ON DELETE CASCADE ON UPDATE CASCADE;

