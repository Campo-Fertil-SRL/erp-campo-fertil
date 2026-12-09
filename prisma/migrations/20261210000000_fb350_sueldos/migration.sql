-- FB-350: sueldos (empleados, convenios del Plus y sus % por mes, meses importados, pagos y adelantos; cargas sociales de
-- los choferes como gasto de flota). Solo tablas y columnas nuevas.
-- AlterTable
ALTER TABLE "gastos_flota" ADD COLUMN     "sueldo_empleado_id" INTEGER;

-- AlterTable
ALTER TABLE "movimientos_tesoreria" ADD COLUMN     "adelanto_sueldo_id" INTEGER,
ADD COLUMN     "pago_sueldo_id" INTEGER;

-- CreateTable
CREATE TABLE "empleados" (
    "id" SERIAL NOT NULL,
    "razon_social_id" INTEGER NOT NULL,
    "legajo" TEXT,
    "nombre" TEXT NOT NULL,
    "cuil" TEXT NOT NULL,
    "fecha_ingreso" DATE,
    "gremio" TEXT,
    "categoria" TEXT,
    "area" TEXT NOT NULL,
    "es_chofer" BOOLEAN NOT NULL DEFAULT false,
    "convenio_plus_id" INTEGER,
    "banco" TEXT,
    "cbu" TEXT,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empleados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "convenios_plus" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "convenios_plus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "porcentajes_convenio" (
    "id" SERIAL NOT NULL,
    "convenio_id" INTEGER NOT NULL,
    "periodo" TEXT NOT NULL,
    "porcentaje" DECIMAL(7,3) NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "porcentajes_convenio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "periodos_sueldo" (
    "id" SERIAL NOT NULL,
    "razon_social_id" INTEGER NOT NULL,
    "periodo" TEXT NOT NULL,
    "archivo" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "periodos_sueldo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sueldos_empleado" (
    "id" SERIAL NOT NULL,
    "periodo_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "gremio" TEXT,
    "categoria" TEXT,
    "remunerativo" DECIMAL(14,2) NOT NULL,
    "no_remunerativo" DECIMAL(14,2) NOT NULL,
    "retenciones" DECIMAL(14,2) NOT NULL,
    "neto" DECIMAL(14,2) NOT NULL,
    "contribuciones" DECIMAL(14,2),
    "costo_empleador" DECIMAL(14,2),
    "plus" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "plus_anterior" DECIMAL(14,2),
    "porcentaje_plus" DECIMAL(7,3),
    "plus_manual" BOOLEAN NOT NULL DEFAULT false,
    "solo_banco" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sueldos_empleado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_sueldo" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "cuenta_id" INTEGER NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "descripcion" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_sueldo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_sueldo_items" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "sueldo_empleado_id" INTEGER NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "pagos_sueldo_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adelantos_sueldo" (
    "id" SERIAL NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "periodo" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "concepto" TEXT,
    "cuenta_id" INTEGER NOT NULL,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adelantos_sueldo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empleados_razon_social_id_cuil_key" ON "empleados"("razon_social_id", "cuil");

-- CreateIndex
CREATE UNIQUE INDEX "convenios_plus_nombre_key" ON "convenios_plus"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "porcentajes_convenio_convenio_id_periodo_key" ON "porcentajes_convenio"("convenio_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "periodos_sueldo_razon_social_id_periodo_key" ON "periodos_sueldo"("razon_social_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "sueldos_empleado_periodo_id_empleado_id_key" ON "sueldos_empleado"("periodo_id", "empleado_id");

-- CreateIndex
CREATE INDEX "pagos_sueldo_fecha_idx" ON "pagos_sueldo"("fecha");

-- CreateIndex
CREATE INDEX "pagos_sueldo_items_pago_id_idx" ON "pagos_sueldo_items"("pago_id");

-- CreateIndex
CREATE INDEX "pagos_sueldo_items_sueldo_empleado_id_idx" ON "pagos_sueldo_items"("sueldo_empleado_id");

-- CreateIndex
CREATE INDEX "adelantos_sueldo_empleado_id_periodo_idx" ON "adelantos_sueldo"("empleado_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_tesoreria_pago_sueldo_id_key" ON "movimientos_tesoreria"("pago_sueldo_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_tesoreria_adelanto_sueldo_id_key" ON "movimientos_tesoreria"("adelanto_sueldo_id");

-- AddForeignKey
ALTER TABLE "gastos_flota" ADD CONSTRAINT "gastos_flota_sueldo_empleado_id_fkey" FOREIGN KEY ("sueldo_empleado_id") REFERENCES "sueldos_empleado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_pago_sueldo_id_fkey" FOREIGN KEY ("pago_sueldo_id") REFERENCES "pagos_sueldo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_adelanto_sueldo_id_fkey" FOREIGN KEY ("adelanto_sueldo_id") REFERENCES "adelantos_sueldo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_convenio_plus_id_fkey" FOREIGN KEY ("convenio_plus_id") REFERENCES "convenios_plus"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "porcentajes_convenio" ADD CONSTRAINT "porcentajes_convenio_convenio_id_fkey" FOREIGN KEY ("convenio_id") REFERENCES "convenios_plus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "periodos_sueldo" ADD CONSTRAINT "periodos_sueldo_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sueldos_empleado" ADD CONSTRAINT "sueldos_empleado_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos_sueldo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sueldos_empleado" ADD CONSTRAINT "sueldos_empleado_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_sueldo_items" ADD CONSTRAINT "pagos_sueldo_items_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_sueldo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_sueldo_items" ADD CONSTRAINT "pagos_sueldo_items_sueldo_empleado_id_fkey" FOREIGN KEY ("sueldo_empleado_id") REFERENCES "sueldos_empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelantos_sueldo" ADD CONSTRAINT "adelantos_sueldo_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

