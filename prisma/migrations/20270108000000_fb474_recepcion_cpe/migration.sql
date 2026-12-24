-- FB-474: lo que pesó y midió la planta al confirmar el arribo de una carta de porte (bruto, tara, humedad, mermas y neto). Aditiva.
-- CreateTable
CREATE TABLE "recepciones_cpe" (
    "id" SERIAL NOT NULL,
    "ctg" TEXT NOT NULL,
    "bruto" INTEGER NOT NULL,
    "tara" INTEGER NOT NULL,
    "humedad" DECIMAL(5,2) NOT NULL,
    "producto_id" INTEGER,
    "pct_humedad" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "pct_volatil" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "pct_manipuleo" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "pct_zaranda" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "kg_humedad" INTEGER NOT NULL DEFAULT 0,
    "kg_volatil" INTEGER NOT NULL DEFAULT 0,
    "kg_manipuleo" INTEGER NOT NULL DEFAULT 0,
    "kg_zaranda" INTEGER NOT NULL DEFAULT 0,
    "neto" INTEGER NOT NULL DEFAULT 0,
    "arribo_en" TIMESTAMP(3),
    "definitiva_en" TIMESTAMP(3),
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recepciones_cpe_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recepciones_cpe_ctg_key" ON "recepciones_cpe"("ctg");

