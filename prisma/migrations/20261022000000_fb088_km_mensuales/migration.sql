-- FB-088: kilómetros totales por camión y mes, informados por Administración. Aditiva: solo crea una tabla nueva.
-- CreateTable
CREATE TABLE "km_mensuales_equipo" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "mes" DATE NOT NULL,
    "km" INTEGER NOT NULL,
    "observaciones" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "km_mensuales_equipo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "km_mensuales_equipo_mes_idx" ON "km_mensuales_equipo"("mes");

-- CreateIndex
CREATE UNIQUE INDEX "km_mensuales_equipo_equipo_id_mes_key" ON "km_mensuales_equipo"("equipo_id", "mes");

-- AddForeignKey
ALTER TABLE "km_mensuales_equipo" ADD CONSTRAINT "km_mensuales_equipo_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
