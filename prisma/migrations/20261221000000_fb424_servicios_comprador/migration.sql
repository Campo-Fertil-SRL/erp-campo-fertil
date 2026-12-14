-- FB-424: precios de servicios por comprador, servicios de cada egreso (CTG) y liquidación del comprador con factor, flete, IVA, deducciones y neto (aditiva)
-- AlterTable
ALTER TABLE "liquidaciones_contrato" ADD COLUMN     "deducciones" DECIMAL(16,2),
ADD COLUMN     "detalle_deducciones" TEXT,
ADD COLUMN     "factor_tn" DECIMAL(14,2),
ADD COLUMN     "flete_tn" DECIMAL(14,2),
ADD COLUMN     "iva" DECIMAL(16,2),
ADD COLUMN     "iva_pct" DECIMAL(5,2),
ADD COLUMN     "neto_pagar" DECIMAL(16,2);

-- CreateTable
CREATE TABLE "precios_servicio_comprador" (
    "id" SERIAL NOT NULL,
    "comprador_id" INTEGER NOT NULL,
    "producto_id" INTEGER,
    "concepto" TEXT NOT NULL,
    "calculo" TEXT NOT NULL,
    "precio" DECIMAL(14,4) NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'USD',
    "humedad_desde" DECIMAL(5,2),
    "por_fraccion" BOOLEAN NOT NULL DEFAULT true,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" INTEGER,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "precios_servicio_comprador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servicios_egreso" (
    "id" SERIAL NOT NULL,
    "egreso_id" INTEGER NOT NULL,
    "concepto" TEXT NOT NULL,
    "calculo" TEXT NOT NULL,
    "precio" DECIMAL(14,4) NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'USD',
    "cantidad" DECIMAL(12,3) NOT NULL,
    "puntos" DECIMAL(6,2),
    "importe" DECIMAL(14,2) NOT NULL,
    "factura" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "servicios_egreso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "precios_servicio_comprador_comprador_id_idx" ON "precios_servicio_comprador"("comprador_id");

-- CreateIndex
CREATE INDEX "servicios_egreso_egreso_id_idx" ON "servicios_egreso"("egreso_id");

-- AddForeignKey
ALTER TABLE "precios_servicio_comprador" ADD CONSTRAINT "precios_servicio_comprador_comprador_id_fkey" FOREIGN KEY ("comprador_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicios_egreso" ADD CONSTRAINT "servicios_egreso_egreso_id_fkey" FOREIGN KEY ("egreso_id") REFERENCES "egresos_planta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

