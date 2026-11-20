-- CreateTable
CREATE TABLE "contratos_cereal" (
    "id" SERIAL NOT NULL,
    "numero" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "comprador_id" INTEGER NOT NULL,
    "producto_id" INTEGER NOT NULL,
    "razon_social_id" INTEGER,
    "toneladas" DECIMAL(12,3) NOT NULL,
    "entrega_desde" DATE,
    "entrega_hasta" DATE,
    "destino" TEXT,
    "corredor" TEXT,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contratos_cereal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fijaciones_contrato" (
    "id" SERIAL NOT NULL,
    "contrato_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "toneladas" DECIMAL(12,3) NOT NULL,
    "precio" DECIMAL(14,2) NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'USD',
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fijaciones_contrato_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contratos_cereal_producto_id_fecha_idx" ON "contratos_cereal"("producto_id", "fecha");

-- CreateIndex
CREATE INDEX "fijaciones_contrato_contrato_id_idx" ON "fijaciones_contrato"("contrato_id");

-- AddForeignKey
ALTER TABLE "contratos_cereal" ADD CONSTRAINT "contratos_cereal_comprador_id_fkey" FOREIGN KEY ("comprador_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos_cereal" ADD CONSTRAINT "contratos_cereal_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos_cereal" ADD CONSTRAINT "contratos_cereal_razon_social_id_fkey" FOREIGN KEY ("razon_social_id") REFERENCES "razones_sociales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fijaciones_contrato" ADD CONSTRAINT "fijaciones_contrato_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contratos_cereal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

