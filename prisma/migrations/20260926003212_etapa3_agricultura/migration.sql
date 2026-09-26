-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "cosecha_id" INTEGER,
ADD COLUMN     "tipo_transporte" TEXT NOT NULL DEFAULT 'PROPIO',
ADD COLUMN     "transportista_id" INTEGER;

-- CreateTable
CREATE TABLE "cultivos" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "producto_carga_id" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "cultivos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "siembras" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "campania_id" INTEGER NOT NULL,
    "lote_id" INTEGER NOT NULL,
    "cultivo_id" INTEGER NOT NULL,
    "superficie_sembrada" DECIMAL(12,2) NOT NULL,
    "fecha_siembra" DATE,
    "hectareas_cosechadas" DECIMAL(12,2),
    "estado" TEXT NOT NULL DEFAULT 'PLANIFICADA',
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "siembras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tipos_labor" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tipos_labor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "articulos" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "categoria" TEXT,
    "unidad" TEXT NOT NULL,
    "stock_minimo" DECIMAL(14,3),
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "articulos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "depositos" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "ubicacion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "depositos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_articulos" (
    "articulo_id" INTEGER NOT NULL,
    "deposito_id" INTEGER NOT NULL,
    "cantidad" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "costo_promedio" DECIMAL(16,4) NOT NULL DEFAULT 0,

    CONSTRAINT "stock_articulos_pkey" PRIMARY KEY ("articulo_id","deposito_id")
);

-- CreateTable
CREATE TABLE "movimientos_stock" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "articulo_id" INTEGER NOT NULL,
    "deposito_id" INTEGER NOT NULL,
    "cantidad" DECIMAL(14,3) NOT NULL,
    "costo_unitario" DECIMAL(16,4) NOT NULL,
    "costo_total" DECIMAL(14,2) NOT NULL,
    "proveedor_id" INTEGER,
    "labor_id" INTEGER,
    "lote_proveedor" TEXT,
    "vencimiento" DATE,
    "comprobante" TEXT,
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labores" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "campania_id" INTEGER NOT NULL,
    "lote_id" INTEGER NOT NULL,
    "siembra_id" INTEGER,
    "tipo_labor_id" INTEGER NOT NULL,
    "equipo_id" INTEGER,
    "operador" TEXT,
    "contratista_id" INTEGER,
    "hectareas" DECIMAL(12,2) NOT NULL,
    "horas" DECIMAL(8,2),
    "costo_servicio" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "combustible_litros" DECIMAL(10,2),
    "costo_insumos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "costo_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "labores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cosechas" (
    "id" SERIAL NOT NULL,
    "siembra_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "toneladas" DECIMAL(12,3) NOT NULL,
    "humedad" DECIMAL(5,2),
    "destino" TEXT,
    "precio_tn" DECIMAL(14,2),
    "ingreso" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cosechas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias_gasto" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "categorias_gasto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_agricolas" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "campania_id" INTEGER NOT NULL,
    "categoria_id" INTEGER NOT NULL,
    "descripcion" TEXT NOT NULL,
    "proveedor_id" INTEGER,
    "importe" DECIMAL(14,2) NOT NULL,
    "clase" TEXT NOT NULL,
    "metodo" TEXT NOT NULL,
    "campo_id" INTEGER,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gastos_agricolas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_distribucion" (
    "id" SERIAL NOT NULL,
    "gasto_id" INTEGER NOT NULL,
    "siembra_id" INTEGER NOT NULL,
    "porcentaje" DECIMAL(9,4) NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "gastos_distribucion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reglas_comision_agricola" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "beneficiario" TEXT NOT NULL,
    "cultivo_id" INTEGER,
    "base" TEXT NOT NULL,
    "escalas" TEXT NOT NULL,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "reglas_comision_agricola_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comisiones_agricolas" (
    "id" SERIAL NOT NULL,
    "siembra_id" INTEGER NOT NULL,
    "regla_id" INTEGER NOT NULL,
    "regla_snapshot" JSONB NOT NULL,
    "beneficiario" TEXT NOT NULL,
    "rendimiento_kg_ha" DECIMAL(12,2) NOT NULL,
    "base_tipo" TEXT NOT NULL,
    "base_importe" DECIMAL(14,2) NOT NULL,
    "porcentaje" DECIMAL(6,3) NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'CALCULADA',
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" INTEGER,

    CONSTRAINT "comisiones_agricolas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cultivos_nombre_key" ON "cultivos"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "siembras_campania_id_lote_id_cultivo_id_key" ON "siembras"("campania_id", "lote_id", "cultivo_id");

-- CreateIndex
CREATE UNIQUE INDEX "tipos_labor_nombre_key" ON "tipos_labor"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "articulos_nombre_key" ON "articulos"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "depositos_nombre_key" ON "depositos"("nombre");

-- CreateIndex
CREATE INDEX "movimientos_stock_articulo_id_deposito_id_idx" ON "movimientos_stock"("articulo_id", "deposito_id");

-- CreateIndex
CREATE INDEX "movimientos_stock_labor_id_idx" ON "movimientos_stock"("labor_id");

-- CreateIndex
CREATE INDEX "labores_campania_id_lote_id_idx" ON "labores"("campania_id", "lote_id");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_gasto_nombre_key" ON "categorias_gasto"("nombre");

-- CreateIndex
CREATE INDEX "gastos_distribucion_siembra_id_idx" ON "gastos_distribucion"("siembra_id");

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_cosecha_id_fkey" FOREIGN KEY ("cosecha_id") REFERENCES "cosechas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viajes" ADD CONSTRAINT "viajes_transportista_id_fkey" FOREIGN KEY ("transportista_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cultivos" ADD CONSTRAINT "cultivos_producto_carga_id_fkey" FOREIGN KEY ("producto_carga_id") REFERENCES "productos_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "siembras" ADD CONSTRAINT "siembras_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "siembras" ADD CONSTRAINT "siembras_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "siembras" ADD CONSTRAINT "siembras_cultivo_id_fkey" FOREIGN KEY ("cultivo_id") REFERENCES "cultivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_articulos" ADD CONSTRAINT "stock_articulos_articulo_id_fkey" FOREIGN KEY ("articulo_id") REFERENCES "articulos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_articulos" ADD CONSTRAINT "stock_articulos_deposito_id_fkey" FOREIGN KEY ("deposito_id") REFERENCES "depositos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_articulo_id_fkey" FOREIGN KEY ("articulo_id") REFERENCES "articulos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_deposito_id_fkey" FOREIGN KEY ("deposito_id") REFERENCES "depositos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_labor_id_fkey" FOREIGN KEY ("labor_id") REFERENCES "labores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_siembra_id_fkey" FOREIGN KEY ("siembra_id") REFERENCES "siembras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_tipo_labor_id_fkey" FOREIGN KEY ("tipo_labor_id") REFERENCES "tipos_labor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labores" ADD CONSTRAINT "labores_contratista_id_fkey" FOREIGN KEY ("contratista_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cosechas" ADD CONSTRAINT "cosechas_siembra_id_fkey" FOREIGN KEY ("siembra_id") REFERENCES "siembras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_campania_id_fkey" FOREIGN KEY ("campania_id") REFERENCES "campanias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "categorias_gasto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agricolas" ADD CONSTRAINT "gastos_agricolas_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_distribucion" ADD CONSTRAINT "gastos_distribucion_gasto_id_fkey" FOREIGN KEY ("gasto_id") REFERENCES "gastos_agricolas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_distribucion" ADD CONSTRAINT "gastos_distribucion_siembra_id_fkey" FOREIGN KEY ("siembra_id") REFERENCES "siembras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_comision_agricola" ADD CONSTRAINT "reglas_comision_agricola_cultivo_id_fkey" FOREIGN KEY ("cultivo_id") REFERENCES "cultivos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comisiones_agricolas" ADD CONSTRAINT "comisiones_agricolas_siembra_id_fkey" FOREIGN KEY ("siembra_id") REFERENCES "siembras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comisiones_agricolas" ADD CONSTRAINT "comisiones_agricolas_regla_id_fkey" FOREIGN KEY ("regla_id") REFERENCES "reglas_comision_agricola"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
