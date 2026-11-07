-- FB-161: rentabilidad de flota (aditiva: columnas nuevas opcionales y tablas nuevas; no modifica ni borra datos)
-- AlterTable
ALTER TABLE "equipos" ADD COLUMN     "fecha_baja" DATE,
ADD COLUMN     "fecha_incorporacion" DATE,
ADD COLUMN     "metodo_depreciacion" TEXT NOT NULL DEFAULT 'LINEAL',
ADD COLUMN     "motivo_baja" TEXT,
ADD COLUMN     "valor_adquisicion" DECIMAL(14,2),
ADD COLUMN     "valor_asegurado" DECIMAL(14,2),
ADD COLUMN     "valor_residual" DECIMAL(14,2),
ADD COLUMN     "vida_util_meses" INTEGER;

-- AlterTable
ALTER TABLE "estados_equipo" ADD COLUMN     "motivo_parada" TEXT;

-- CreateTable
CREATE TABLE "asignaciones_equipo" (
    "id" SERIAL NOT NULL,
    "camion_id" INTEGER NOT NULL,
    "acoplado_id" INTEGER,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asignaciones_equipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_compartidos_flota" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "categoria" TEXT NOT NULL,
    "categoria_id" INTEGER,
    "descripcion" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "alcance" TEXT NOT NULL DEFAULT 'COMPARTIDO',
    "criterio" TEXT,
    "numero_factura" TEXT,
    "proveedor_id" INTEGER,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gastos_compartidos_flota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_compartidos_equipos" (
    "id" SERIAL NOT NULL,
    "gasto_id" INTEGER NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "porcentaje" DECIMAL(7,4),

    CONSTRAINT "gastos_compartidos_equipos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingresos_flota" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'SERVICIO_ADICIONAL',
    "descripcion" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "cliente_id" INTEGER,
    "viaje_id" INTEGER,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ingresos_flota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cierres_rentabilidad" (
    "id" SERIAL NOT NULL,
    "mes" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "cerrado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cierres_rentabilidad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ajustes_rentabilidad" (
    "id" SERIAL NOT NULL,
    "mes" TEXT NOT NULL,
    "equipo_id" INTEGER,
    "seccion" TEXT NOT NULL,
    "linea" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "motivo" TEXT NOT NULL,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ajustes_rentabilidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asignaciones_equipo_camion_id_desde_idx" ON "asignaciones_equipo"("camion_id", "desde");

-- CreateIndex
CREATE INDEX "asignaciones_equipo_acoplado_id_desde_idx" ON "asignaciones_equipo"("acoplado_id", "desde");

-- CreateIndex
CREATE INDEX "gastos_compartidos_flota_fecha_idx" ON "gastos_compartidos_flota"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "gastos_compartidos_equipos_gasto_id_equipo_id_key" ON "gastos_compartidos_equipos"("gasto_id", "equipo_id");

-- CreateIndex
CREATE INDEX "ingresos_flota_equipo_id_fecha_idx" ON "ingresos_flota"("equipo_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "cierres_rentabilidad_mes_key" ON "cierres_rentabilidad"("mes");

-- CreateIndex
CREATE INDEX "ajustes_rentabilidad_mes_idx" ON "ajustes_rentabilidad"("mes");

-- AddForeignKey
ALTER TABLE "asignaciones_equipo" ADD CONSTRAINT "asignaciones_equipo_camion_id_fkey" FOREIGN KEY ("camion_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_equipo" ADD CONSTRAINT "asignaciones_equipo_acoplado_id_fkey" FOREIGN KEY ("acoplado_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_compartidos_flota" ADD CONSTRAINT "gastos_compartidos_flota_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "categorias_gasto_flota"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_compartidos_equipos" ADD CONSTRAINT "gastos_compartidos_equipos_gasto_id_fkey" FOREIGN KEY ("gasto_id") REFERENCES "gastos_compartidos_flota"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_compartidos_equipos" ADD CONSTRAINT "gastos_compartidos_equipos_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_flota" ADD CONSTRAINT "ingresos_flota_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingresos_flota" ADD CONSTRAINT "ingresos_flota_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ajustes_rentabilidad" ADD CONSTRAINT "ajustes_rentabilidad_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Datos iniciales (no modifica importes):
-- 1) Historial de asociaciones: cada equipo (tractor + acoplado) activo arranca vigente desde su alta.
INSERT INTO "asignaciones_equipo" ("camion_id", "acoplado_id", "desde", "origen", "observaciones", "actualizado_en")
SELECT u."camion_id", u."acoplado_id", u."creado_en"::date, 'UNIDAD', 'Equipo ' || u."nombre" || ' (cargado al habilitar la rentabilidad de flota)', CURRENT_TIMESTAMP
FROM "unidades" u WHERE u."activo" = true;
-- 2) Motivo de parada de los estados que cuentan como parado.
UPDATE "estados_equipo" SET "motivo_parada" = 'MANTENIMIENTO' WHERE "motivo_parada" IS NULL AND ("nombre" ILIKE '%mantenimiento%' OR "nombre" ILIKE '%taller%');
UPDATE "estados_equipo" SET "motivo_parada" = 'OTRO' WHERE "motivo_parada" IS NULL AND "cuenta_parado" = true;
