-- FB-155: $/km estimados de service y cubiertas (aditiva)
CREATE TABLE "costos_km_estimados" (
    "id" SERIAL NOT NULL,
    "tipo" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "costos_km_estimados_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "costos_km_estimados_tipo_desde_key" ON "costos_km_estimados"("tipo", "desde");
