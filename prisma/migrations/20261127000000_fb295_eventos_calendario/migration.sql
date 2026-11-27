-- FB-295: eventos cargados a mano en el calendario. Tabla nueva; no modifica datos.
-- CreateTable
CREATE TABLE "eventos_calendario" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "hora" TEXT,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "usuario_id" INTEGER,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_calendario_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eventos_calendario_fecha_idx" ON "eventos_calendario"("fecha");

