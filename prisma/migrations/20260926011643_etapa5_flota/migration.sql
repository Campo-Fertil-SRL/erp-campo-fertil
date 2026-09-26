-- AlterTable
ALTER TABLE "movimientos_stock" ADD COLUMN     "mantenimiento_id" INTEGER;

-- CreateTable
CREATE TABLE "cargas_combustible" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "chofer_id" INTEGER,
    "proveedor_id" INTEGER,
    "viaje_id" INTEGER,
    "labor_id" INTEGER,
    "litros" DECIMAL(10,2) NOT NULL,
    "precio_litro" DECIMAL(12,2) NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "odometro" INTEGER,
    "horometro" DECIMAL(10,1),
    "tanque_lleno" BOOLEAN NOT NULL DEFAULT true,
    "comprobante" TEXT,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cargas_combustible_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mantenimientos" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "servicio" TEXT NOT NULL,
    "km" INTEGER,
    "horas" DECIMAL(10,1),
    "taller_id" INTEGER,
    "descripcion" TEXT,
    "mano_obra" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "costo_repuestos" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "costo_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "proxima_fecha" DATE,
    "proximo_km" INTEGER,
    "proximas_horas" DECIMAL(10,1),
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mantenimientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cubiertas" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "marca" TEXT,
    "modelo" TEXT,
    "medida" TEXT NOT NULL,
    "serie" TEXT,
    "proveedor_id" INTEGER,
    "fecha_compra" DATE,
    "costo_compra" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "costo_acumulado" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'STOCK',
    "km_acumulados" INTEGER NOT NULL DEFAULT 0,
    "recapados" INTEGER NOT NULL DEFAULT 0,
    "equipo_id" INTEGER,
    "posicion" TEXT,
    "observaciones" TEXT,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cubiertas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instalaciones_cubiertas" (
    "id" SERIAL NOT NULL,
    "cubierta_id" INTEGER NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "posicion" TEXT NOT NULL,
    "fecha_instalacion" DATE NOT NULL,
    "km_instalacion" INTEGER NOT NULL,
    "fecha_retiro" DATE,
    "km_retiro" INTEGER,
    "km_recorridos" INTEGER,
    "motivo_retiro" TEXT,

    CONSTRAINT "instalaciones_cubiertas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_cubiertas" (
    "id" SERIAL NOT NULL,
    "cubierta_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "detalle" TEXT,
    "costo" DECIMAL(14,2),
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_cubiertas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_flota" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "categoria" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "proveedor_id" INTEGER,
    "viaje_id" INTEGER,
    "importe" DECIMAL(14,2) NOT NULL,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gastos_flota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tipos_documento" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "aplica_a" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tipos_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documentos" (
    "id" SERIAL NOT NULL,
    "tipo_documento_id" INTEGER NOT NULL,
    "equipo_id" INTEGER,
    "chofer_id" INTEGER,
    "numero" TEXT,
    "emision" DATE,
    "vencimiento" DATE NOT NULL,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cargas_combustible_equipo_id_fecha_idx" ON "cargas_combustible"("equipo_id", "fecha");

-- CreateIndex
CREATE INDEX "mantenimientos_equipo_id_fecha_idx" ON "mantenimientos"("equipo_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "cubiertas_codigo_key" ON "cubiertas"("codigo");

-- CreateIndex
CREATE INDEX "instalaciones_cubiertas_equipo_id_idx" ON "instalaciones_cubiertas"("equipo_id");

-- CreateIndex
CREATE UNIQUE INDEX "tipos_documento_nombre_key" ON "tipos_documento"("nombre");

-- CreateIndex
CREATE INDEX "documentos_vencimiento_idx" ON "documentos"("vencimiento");

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_mantenimiento_id_fkey" FOREIGN KEY ("mantenimiento_id") REFERENCES "mantenimientos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargas_combustible" ADD CONSTRAINT "cargas_combustible_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargas_combustible" ADD CONSTRAINT "cargas_combustible_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargas_combustible" ADD CONSTRAINT "cargas_combustible_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargas_combustible" ADD CONSTRAINT "cargas_combustible_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargas_combustible" ADD CONSTRAINT "cargas_combustible_labor_id_fkey" FOREIGN KEY ("labor_id") REFERENCES "labores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mantenimientos" ADD CONSTRAINT "mantenimientos_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mantenimientos" ADD CONSTRAINT "mantenimientos_taller_id_fkey" FOREIGN KEY ("taller_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cubiertas" ADD CONSTRAINT "cubiertas_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cubiertas" ADD CONSTRAINT "cubiertas_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalaciones_cubiertas" ADD CONSTRAINT "instalaciones_cubiertas_cubierta_id_fkey" FOREIGN KEY ("cubierta_id") REFERENCES "cubiertas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalaciones_cubiertas" ADD CONSTRAINT "instalaciones_cubiertas_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_cubiertas" ADD CONSTRAINT "eventos_cubiertas_cubierta_id_fkey" FOREIGN KEY ("cubierta_id") REFERENCES "cubiertas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_flota" ADD CONSTRAINT "gastos_flota_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_flota" ADD CONSTRAINT "gastos_flota_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_flota" ADD CONSTRAINT "gastos_flota_viaje_id_fkey" FOREIGN KEY ("viaje_id") REFERENCES "viajes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_tipo_documento_id_fkey" FOREIGN KEY ("tipo_documento_id") REFERENCES "tipos_documento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
