-- FB-320: stock por lote (lote vacío = sin lote)
-- CreateTable
CREATE TABLE "stock_lotes" (
    "id" SERIAL NOT NULL,
    "articulo_id" INTEGER NOT NULL,
    "deposito_id" INTEGER NOT NULL,
    "lote" TEXT NOT NULL DEFAULT '',
    "vencimiento" DATE,
    "cantidad" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "stock_lotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_lotes_articulo_id_deposito_id_lote_key" ON "stock_lotes"("articulo_id", "deposito_id", "lote");

-- AddForeignKey
ALTER TABLE "stock_lotes" ADD CONSTRAINT "stock_lotes_articulo_id_fkey" FOREIGN KEY ("articulo_id") REFERENCES "articulos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lotes" ADD CONSTRAINT "stock_lotes_deposito_id_fkey" FOREIGN KEY ("deposito_id") REFERENCES "depositos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- El stock que ya estaba cargado queda «sin lote»
INSERT INTO "stock_lotes" ("articulo_id", "deposito_id", "lote", "cantidad") SELECT "articulo_id", "deposito_id", '', "cantidad" FROM "stock_articulos" WHERE "cantidad" <> 0;
