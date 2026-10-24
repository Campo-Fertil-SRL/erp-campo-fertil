-- FB-084: gastos agrícolas del ciclo (mano de obra, luz, internet…) y precio por ha de labores de terceros con vigencia. Aditiva: solo crea dos tablas nuevas.
-- CreateTable
CREATE TABLE "gastos_agro_ciclo" (
    "id" SERIAL NOT NULL,
    "ciclo" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "rubro" TEXT NOT NULL,
    "campo_id" INTEGER,
    "descripcion" TEXT NOT NULL,
    "proveedor_id" INTEGER,
    "importe" DECIMAL(14,2) NOT NULL,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gastos_agro_ciclo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarifas_labor_ha" (
    "id" SERIAL NOT NULL,
    "tipo_labor_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "precio_ha" DECIMAL(14,2) NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tarifas_labor_ha_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gastos_agro_ciclo_ciclo_idx" ON "gastos_agro_ciclo"("ciclo");

-- CreateIndex
CREATE UNIQUE INDEX "tarifas_labor_ha_tipo_labor_id_desde_key" ON "tarifas_labor_ha"("tipo_labor_id", "desde");

-- AddForeignKey
ALTER TABLE "gastos_agro_ciclo" ADD CONSTRAINT "gastos_agro_ciclo_campo_id_fkey" FOREIGN KEY ("campo_id") REFERENCES "campos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_agro_ciclo" ADD CONSTRAINT "gastos_agro_ciclo_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas_labor_ha" ADD CONSTRAINT "tarifas_labor_ha_tipo_labor_id_fkey" FOREIGN KEY ("tipo_labor_id") REFERENCES "tipos_labor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

