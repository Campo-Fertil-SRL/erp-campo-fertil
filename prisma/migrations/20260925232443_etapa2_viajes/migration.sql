-- CreateTable
CREATE TABLE "parametros" (
    "id" SERIAL NOT NULL,
    "clave" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "valor" TEXT NOT NULL,
    "descripcion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "parametros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zonas" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "km_maximo" INTEGER,
    "requiere_retorno" BOOLEAN NOT NULL DEFAULT false,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "zonas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lugares" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "localidad" TEXT,
    "provincia" TEXT,
    "zona_id" INTEGER NOT NULL,
    "km_desde_base" INTEGER,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "lugares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productos_carga" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "productos_carga_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarifas" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "modalidad" TEXT NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL,
    "cliente_id" INTEGER,
    "origen_id" INTEGER,
    "destino_id" INTEGER,
    "producto_id" INTEGER,
    "zona_id" INTEGER,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tarifas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "viajes" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "cliente_id" INTEGER NOT NULL,
    "origen_id" INTEGER NOT NULL,
    "destino_id" INTEGER NOT NULL,
    "producto_id" INTEGER,
    "toneladas" DECIMAL(10,3),
    "camion_id" INTEGER,
    "acoplado_id" INTEGER,
    "chofer_id" INTEGER,
    "km_estimados" INTEGER,
    "km_reales" INTEGER,
    "km_cargados" INTEGER,
    "km_vacios" INTEGER,
    "tarifa_id" INTEGER,
    "tarifa_modalidad" TEXT,
    "tarifa_valor" DECIMAL(14,2),
    "importe_manual" BOOLEAN NOT NULL DEFAULT false,
    "importe" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "comision_porcentaje" DECIMAL(5,2),
    "comision_importe" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "viaje_ida_id" INTEGER,
    "retorno_estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "observaciones" TEXT,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "viajes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_estados_viaje" (
    "id" SERIAL NOT NULL,
    "viaje_id" INTEGER NOT NULL,
    "estado" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" INTEGER,
    "observacion" TEXT,

    CONSTRAINT "historial_estados_viaje_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_viaje" (
    "id" SERIAL NOT NULL,
    "viaje_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "descripcion" TEXT,
    "importe" DECIMAL(14,2) NOT NULL,
    "fecha" DATE NOT NULL,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gastos_viaje_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parametros_clave_key" ON "parametros"("clave");

-- CreateIndex
CREATE UNIQUE INDEX "zonas_nombre_key" ON "zonas"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "lugares_nombre_key" ON "lugares"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "productos_carga_nombre_key" ON "productos_carga"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "viajes_numero_key" ON "viajes"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "viajes_viaje_ida_id_key" ON "viajes"("viaje_ida_id");

-- CreateIndex
CREATE INDEX "viajes_fecha_idx" ON "viajes"("fecha");

-- CreateIndex
CREATE INDEX "viajes_estado_idx" ON "viajes"("estado");

-- CreateIndex
CREATE INDEX "viajes_camion_id_idx" ON "viajes"("camion_id");

-- CreateIndex
CREATE INDEX "historial_estados_viaje_viaje_id_fecha_idx" ON "historial_estados_viaje"("viaje_id", "fecha");

-- CreateIndex
CREATE INDEX "gastos_viaje_viaje_id_idx" ON "gastos_viaje"("viaje_id");

-- AddForeignKey
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "zonas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_origen_id_fkey" FOREIGN KEY ("origen_id") REFERENCES "lugares"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_destino_id_fkey" FOREIGN KEY ("destino_id") REFERENCES "lugares"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "zonas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_origen_id_fkey" FOREIGN KEY ("origen_id") REFERENCES "lugares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_destino_id_fkey" FOREIGN KEY ("destino_id") REFERENCES "lugares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_camion_id_fkey" FOREIGN KEY ("camion_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_acoplado_id_fkey" FOREIGN KEY ("acoplado_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_tarifa_id_fkey" FOREIGN KEY ("tarifa_id") REFERENCES "tarifas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_viaje_ida_id_fkey" FOREIGN KEY ("viaje_ida_id") REFERENCES "viajes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_estados_viaje" ADD CONSTRAINT "historial_estados_viaje_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_estados_viaje" ADD CONSTRAINT "historial_estados_viaje_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_viaje" ADD CONSTRAINT "gastos_viaje_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

