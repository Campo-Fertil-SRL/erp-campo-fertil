-- FB-261: liquidaciones del comprador (gastos) por contrato de venta. Aditiva.
-- CreateTable
CREATE TABLE "liquidaciones_contrato" (
    "id" SERIAL NOT NULL,
    "contrato_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "numero" TEXT,
    "observaciones" TEXT,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "liquidaciones_contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos_liquidacion" (
    "id" SERIAL NOT NULL,
    "liquidacion_id" INTEGER NOT NULL,
    "concepto" TEXT NOT NULL,
    "detalle" TEXT,
    "importe" DECIMAL(14,2) NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'ARS',

    CONSTRAINT "gastos_liquidacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "liquidaciones_contrato_contrato_id_idx" ON "liquidaciones_contrato"("contrato_id");

-- CreateIndex
CREATE INDEX "gastos_liquidacion_liquidacion_id_idx" ON "gastos_liquidacion"("liquidacion_id");

-- AddForeignKey
ALTER TABLE "liquidaciones_contrato" ADD CONSTRAINT "liquidaciones_contrato_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contratos_cereal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_liquidacion" ADD CONSTRAINT "gastos_liquidacion_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones_contrato"("id") ON DELETE CASCADE ON UPDATE CASCADE;

