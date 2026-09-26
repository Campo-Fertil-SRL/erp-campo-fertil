-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "comision_base" TEXT,
ADD COLUMN     "comision_regla_id" INTEGER,
ADD COLUMN     "comision_valor" DECIMAL(14,4),
ADD COLUMN     "liquidacion_id" INTEGER;

-- CreateTable
CREATE TABLE "reglas_comision_chofer" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "valor" DECIMAL(14,4) NOT NULL,
    "chofer_id" INTEGER,
    "cliente_id" INTEGER,
    "producto_id" INTEGER,
    "zona_id" INTEGER,
    "km_desde" INTEGER,
    "km_hasta" INTEGER,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "reglas_comision_chofer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adelantos_chofer" (
    "id" SERIAL NOT NULL,
    "chofer_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "concepto" TEXT NOT NULL,
    "medio" TEXT,
    "liquidacion_id" INTEGER,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adelantos_chofer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liquidaciones" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "chofer_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "cantidad_viajes" INTEGER NOT NULL DEFAULT 0,
    "toneladas" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "facturacion" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "comision" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "viaticos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adicionales" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "descuentos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adelantos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "fecha_pago" DATE,
    "medio_pago" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "liquidaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liquidacion_items" (
    "id" SERIAL NOT NULL,
    "liquidacion_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "viaje_id" INTEGER,
    "descripcion" TEXT NOT NULL,
    "fecha" DATE,
    "toneladas" DECIMAL(12,3),
    "facturacion" DECIMAL(14,2),
    "base" TEXT,
    "valor" DECIMAL(14,4),
    "importe" DECIMAL(14,2) NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "liquidacion_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_liquidaciones" (
    "id" SERIAL NOT NULL,
    "liquidacion_id" INTEGER NOT NULL,
    "estado" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" INTEGER,
    "observacion" TEXT,

    CONSTRAINT "historial_liquidaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "liquidaciones_numero_key" ON "liquidaciones"("numero");

-- CreateIndex
CREATE INDEX "liquidacion_items_liquidacion_id_idx" ON "liquidacion_items"("liquidacion_id");

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_comision_regla_id_fkey" FOREIGN KEY ("comision_regla_id") REFERENCES "reglas_comision_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_chofer" ADD CONSTRAINT "reglas_comision_chofer_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_chofer" ADD CONSTRAINT "reglas_comision_chofer_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_chofer" ADD CONSTRAINT "reglas_comision_chofer_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_chofer" ADD CONSTRAINT "reglas_comision_chofer_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "zonas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelantos_chofer" ADD CONSTRAINT "adelantos_chofer_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelantos_chofer" ADD CONSTRAINT "adelantos_chofer_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liquidaciones" ADD CONSTRAINT "liquidaciones_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liquidacion_items" ADD CONSTRAINT "liquidacion_items_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_liquidaciones" ADD CONSTRAINT "historial_liquidaciones_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
