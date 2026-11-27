-- FB-297: eventos del calendario que se repiten y aviso por mail (aditiva)
-- AlterTable
ALTER TABLE "eventos_calendario" ADD COLUMN     "aviso_dias" INTEGER,
ADD COLUMN     "aviso_emails" TEXT,
ADD COLUMN     "repetir" TEXT,
ADD COLUMN     "repetir_hasta" DATE;

-- CreateTable
CREATE TABLE "ocurrencias_evento" (
    "id" SERIAL NOT NULL,
    "evento_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "pagado" BOOLEAN NOT NULL DEFAULT false,
    "aviso_enviado_en" TIMESTAMP(3),
    "aviso_error" TEXT,

    CONSTRAINT "ocurrencias_evento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ocurrencias_evento_evento_id_fecha_key" ON "ocurrencias_evento"("evento_id", "fecha");

-- AddForeignKey
ALTER TABLE "ocurrencias_evento" ADD CONSTRAINT "ocurrencias_evento_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "eventos_calendario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

