-- FB-268: insumos de la labor cargados a mano (no tocan el stock). Aditiva.
-- CreateTable
CREATE TABLE "insumos_manuales_labor" (
    "id" SERIAL NOT NULL,
    "labor_id" INTEGER NOT NULL,
    "descripcion" TEXT NOT NULL,
    "categoria" TEXT NOT NULL,
    "cantidad" DECIMAL(14,3),
    "unidad" TEXT,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "insumos_manuales_labor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "insumos_manuales_labor_labor_id_idx" ON "insumos_manuales_labor"("labor_id");

-- AddForeignKey
ALTER TABLE "insumos_manuales_labor" ADD CONSTRAINT "insumos_manuales_labor_labor_id_fkey" FOREIGN KEY ("labor_id") REFERENCES "labores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

