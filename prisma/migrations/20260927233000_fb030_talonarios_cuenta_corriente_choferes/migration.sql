-- FB-030: talonarios de comprobantes internos y cuenta corriente de choferes (ajustes y órdenes de pago).
-- Aditiva: tablas y columnas nuevas; no borra ni cambia datos existentes (solo numera los adelantos ya cargados).
-- AlterTable
ALTER TABLE "adelantos_chofer" ADD COLUMN     "numero" INTEGER,
ADD COLUMN     "pago_id" INTEGER;

-- AlterTable
ALTER TABLE "liquidaciones" ADD COLUMN     "pago_id" INTEGER;

-- AlterTable
ALTER TABLE "movimientos_tesoreria" ADD COLUMN     "pago_chofer_id" INTEGER;

-- CreateTable
CREATE TABLE "talonarios" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "prefijo" TEXT NOT NULL,
    "proximo" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "talonarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ajustes_chofer" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "chofer_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "concepto" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "pago_id" INTEGER,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ajustes_chofer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_chofer" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "chofer_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "medio" TEXT NOT NULL,
    "cuenta_id" INTEGER,
    "total" DECIMAL(14,2) NOT NULL,
    "observaciones" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "es_demo" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_chofer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_chofer_items" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "liquidacion_id" INTEGER,
    "ajuste_id" INTEGER,
    "adelanto_id" INTEGER,
    "descripcion" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "pagos_chofer_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "talonarios_codigo_key" ON "talonarios"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "ajustes_chofer_numero_key" ON "ajustes_chofer"("numero");

-- CreateIndex
CREATE INDEX "ajustes_chofer_chofer_id_idx" ON "ajustes_chofer"("chofer_id");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_chofer_numero_key" ON "pagos_chofer"("numero");

-- CreateIndex
CREATE INDEX "pagos_chofer_chofer_id_idx" ON "pagos_chofer"("chofer_id");

-- CreateIndex
CREATE INDEX "pagos_chofer_items_pago_id_idx" ON "pagos_chofer_items"("pago_id");

-- CreateIndex
CREATE UNIQUE INDEX "adelantos_chofer_numero_key" ON "adelantos_chofer"("numero");

-- AddForeignKey
ALTER TABLE "adelantos_chofer" ADD CONSTRAINT "adelantos_chofer_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liquidaciones" ADD CONSTRAINT "liquidaciones_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_pago_chofer_id_fkey" FOREIGN KEY ("pago_chofer_id") REFERENCES "pagos_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ajustes_chofer" ADD CONSTRAINT "ajustes_chofer_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ajustes_chofer" ADD CONSTRAINT "ajustes_chofer_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_chofer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_chofer" ADD CONSTRAINT "pagos_chofer_chofer_id_fkey" FOREIGN KEY ("chofer_id") REFERENCES "choferes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_chofer_items" ADD CONSTRAINT "pagos_chofer_items_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_chofer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Talonarios: continúan la numeración que ya existe
INSERT INTO "talonarios" ("codigo", "nombre", "prefijo", "proximo") VALUES
  ('LIQUIDACION', 'Liquidación de chofer', 'L', (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "liquidaciones")),
  ('ADELANTO', 'Adelanto a chofer', 'A', 1),
  ('AJUSTE_CHOFER', 'Ajuste de cuenta corriente de chofer', 'AJ', 1),
  ('PAGO_CHOFER', 'Orden de pago a chofer', 'OPC', 1),
  ('ORDEN_COMPRA', 'Orden de compra', 'OC', (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "ordenes_compra")),
  ('RECEPCION', 'Recepción de mercadería', 'REC', (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "recepciones")),
  ('COBRANZA', 'Recibo de cobranza', 'RC', (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "cobranzas")),
  ('PAGO_PROVEEDOR', 'Orden de pago a proveedor', 'OP', (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "pagos"))
ON CONFLICT ("codigo") DO NOTHING;

-- Adelantos ya cargados: número correlativo por fecha de carga
UPDATE "adelantos_chofer" a SET "numero" = n.rn FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "creado_en", "id") AS rn FROM "adelantos_chofer") n WHERE a."id" = n."id" AND a."numero" IS NULL;
UPDATE "talonarios" SET "proximo" = (SELECT COALESCE(MAX("numero"), 0) + 1 FROM "adelantos_chofer") WHERE "codigo" = 'ADELANTO';
