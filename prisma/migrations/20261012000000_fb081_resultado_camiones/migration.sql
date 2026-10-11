-- FB-081: número de factura en los gastos de flota y amortización mensual de cada camión. Aditiva: no borra ni cambia datos.
-- AlterTable
ALTER TABLE "gastos_flota" ADD COLUMN     "numero_factura" TEXT;

-- CreateTable
CREATE TABLE "amortizaciones_camion" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "valor_mensual" DECIMAL(14,2) NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amortizaciones_camion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "amortizaciones_camion_equipo_id_desde_key" ON "amortizaciones_camion"("equipo_id", "desde");

-- AddForeignKey
ALTER TABLE "amortizaciones_camion" ADD CONSTRAINT "amortizaciones_camion_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

