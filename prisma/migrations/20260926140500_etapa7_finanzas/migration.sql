-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "factura_id" INTEGER;

-- CreateTable
CREATE TABLE "cuentas_tesoreria" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "banco" TEXT,
    "numero" TEXT,
    "cbu" TEXT,
    "saldo_inicial" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "fecha_saldo_inicial" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuentas_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_tesoreria" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "cuenta_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "descripcion" TEXT NOT NULL,
    "categoria" TEXT,
    "referencia" TEXT,
    "cobranza_id" INTEGER,
    "pago_id" INTEGER,
    "transferencia_id" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comprobantes_clientes" (
    "id" SERIAL NOT NULL,
    "tipo" TEXT NOT NULL,
    "letra" TEXT NOT NULL,
    "punto_venta" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "vencimiento" DATE,
    "cliente_id" INTEGER NOT NULL,
    "concepto" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "iva" DECIMAL(14,2) NOT NULL,
    "otros_impuestos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'EMITIDO',
    "motivo_anulacion" TEXT,
    "comprobante_asociado_id" INTEGER,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "cae" TEXT,
    "cae_vencimiento" DATE,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comprobantes_clientes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comprobantes_clientes_items" (
    "id" SERIAL NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "descripcion" TEXT NOT NULL,
    "cantidad" DECIMAL(14,4) NOT NULL,
    "precio_unitario" DECIMAL(16,4) NOT NULL,
    "alicuota_iva" DECIMAL(5,2) NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "viaje_id" INTEGER,

    CONSTRAINT "comprobantes_clientes_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cobranzas" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "observaciones" TEXT,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cobranzas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cobranzas_medios" (
    "id" SERIAL NOT NULL,
    "cobranza_id" INTEGER NOT NULL,
    "medio" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "cuenta_id" INTEGER,
    "referencia" TEXT,
    "fecha_diferida" DATE,

    CONSTRAINT "cobranzas_medios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "imputaciones_cobranzas" (
    "id" SERIAL NOT NULL,
    "cobranza_id" INTEGER NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "imputaciones_cobranzas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comprobantes_proveedores" (
    "id" SERIAL NOT NULL,
    "tipo" TEXT NOT NULL,
    "letra" TEXT NOT NULL,
    "punto_venta" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "vencimiento" DATE,
    "proveedor_id" INTEGER NOT NULL,
    "orden_compra_id" INTEGER,
    "concepto" TEXT,
    "centro_costo" TEXT,
    "neto" DECIMAL(14,2) NOT NULL,
    "iva" DECIMAL(14,2) NOT NULL,
    "otros_impuestos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'REGISTRADO',
    "motivo_anulacion" TEXT,
    "comprobante_asociado_id" INTEGER,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comprobantes_proveedores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_medios" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "medio" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "cuenta_id" INTEGER,
    "referencia" TEXT,
    "fecha_diferida" DATE,

    CONSTRAINT "pagos_medios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "imputaciones_pagos" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "comprobante_id" INTEGER NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "imputaciones_pagos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_tesoreria_nombre_key" ON "cuentas_tesoreria"("nombre");

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_cuenta_id_fecha_idx" ON "movimientos_tesoreria"("cuenta_id", "fecha");

-- CreateIndex
CREATE INDEX "comprobantes_clientes_cliente_id_fecha_idx" ON "comprobantes_clientes"("cliente_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "comprobantes_clientes_tipo_letra_punto_venta_numero_key" ON "comprobantes_clientes"("tipo", "letra", "punto_venta", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "cobranzas_numero_key" ON "cobranzas"("numero");

-- CreateIndex
CREATE INDEX "imputaciones_cobranzas_comprobante_id_idx" ON "imputaciones_cobranzas"("comprobante_id");

-- CreateIndex
CREATE INDEX "comprobantes_proveedores_proveedor_id_fecha_idx" ON "comprobantes_proveedores"("proveedor_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "comprobantes_proveedores_proveedor_id_tipo_letra_punto_vent_key" ON "comprobantes_proveedores"("proveedor_id", "tipo", "letra", "punto_venta", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_numero_key" ON "pagos"("numero");

-- CreateIndex
CREATE INDEX "imputaciones_pagos_comprobante_id_idx" ON "imputaciones_pagos"("comprobante_id");

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "comprobantes_clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_cobranza_id_fkey" FOREIGN KEY ("cobranza_id") REFERENCES "cobranzas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_clientes" ADD CONSTRAINT "comprobantes_clientes_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_clientes" ADD CONSTRAINT "comprobantes_clientes_comprobante_asociado_id_fkey" FOREIGN KEY ("comprobante_asociado_id") REFERENCES "comprobantes_clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_clientes_items" ADD CONSTRAINT "comprobantes_clientes_items_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "comprobantes_clientes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobranzas" ADD CONSTRAINT "cobranzas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobranzas_medios" ADD CONSTRAINT "cobranzas_medios_cobranza_id_fkey" FOREIGN KEY ("cobranza_id") REFERENCES "cobranzas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobranzas_medios" ADD CONSTRAINT "cobranzas_medios_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "imputaciones_cobranzas" ADD CONSTRAINT "imputaciones_cobranzas_cobranza_id_fkey" FOREIGN KEY ("cobranza_id") REFERENCES "cobranzas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "imputaciones_cobranzas" ADD CONSTRAINT "imputaciones_cobranzas_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "comprobantes_clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_proveedores" ADD CONSTRAINT "comprobantes_proveedores_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_proveedores" ADD CONSTRAINT "comprobantes_proveedores_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "ordenes_compra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes_proveedores" ADD CONSTRAINT "comprobantes_proveedores_comprobante_asociado_id_fkey" FOREIGN KEY ("comprobante_asociado_id") REFERENCES "comprobantes_proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_medios" ADD CONSTRAINT "pagos_medios_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_medios" ADD CONSTRAINT "pagos_medios_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "imputaciones_pagos" ADD CONSTRAINT "imputaciones_pagos_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "imputaciones_pagos" ADD CONSTRAINT "imputaciones_pagos_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "comprobantes_proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

