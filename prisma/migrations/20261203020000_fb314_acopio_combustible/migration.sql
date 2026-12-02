-- FB-314: acopios de combustible y sus movimientos (aditiva)
-- CreateTable
CREATE TABLE "acopios_combustible" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "ubicacion" TEXT,
    "litros" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "costo_promedio" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acopios_combustible_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_acopio" (
    "id" SERIAL NOT NULL,
    "acopio_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "litros" DECIMAL(14,2) NOT NULL,
    "precio_litro" DECIMAL(14,4) NOT NULL,
    "importe" DECIMAL(16,2) NOT NULL,
    "saldo_litros" DECIMAL(14,2) NOT NULL,
    "proveedor_id" INTEGER,
    "comprobante" TEXT,
    "destino" TEXT,
    "equipo_id" INTEGER,
    "campo_id" INTEGER,
    "destino_texto" TEXT,
    "carga_combustible_id" INTEGER,
    "gasto_agricola_id" INTEGER,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_acopio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "acopios_combustible_nombre_key" ON "acopios_combustible"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_acopio_carga_combustible_id_key" ON "movimientos_acopio"("carga_combustible_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_acopio_gasto_agricola_id_key" ON "movimientos_acopio"("gasto_agricola_id");

-- CreateIndex
CREATE INDEX "movimientos_acopio_acopio_id_fecha_idx" ON "movimientos_acopio"("acopio_id", "fecha");

-- AddForeignKey
ALTER TABLE "movimientos_acopio" ADD CONSTRAINT "movimientos_acopio_acopio_id_fkey" FOREIGN KEY ("acopio_id") REFERENCES "acopios_combustible"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

