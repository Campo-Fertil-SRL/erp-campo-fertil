-- FB-111: una orden de pago a chofer puede pagarse con varios medios (ej. cheque + efectivo), cada uno con su caja o
-- banco. Aditiva: tabla nueva; las órdenes ya cargadas quedan con un medio (el que tenían, por su total).
-- CreateTable
CREATE TABLE "pagos_chofer_medios" (
    "id" SERIAL NOT NULL,
    "pago_id" INTEGER NOT NULL,
    "medio" TEXT NOT NULL,
    "importe" DECIMAL(14,2) NOT NULL,
    "cuenta_id" INTEGER,
    "referencia" TEXT,

    CONSTRAINT "pagos_chofer_medios_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pagos_chofer_medios_pago_id_idx" ON "pagos_chofer_medios"("pago_id");

-- AddForeignKey
ALTER TABLE "pagos_chofer_medios" ADD CONSTRAINT "pagos_chofer_medios_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos_chofer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_chofer_medios" ADD CONSTRAINT "pagos_chofer_medios_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Relleno: cada orden de pago existente con su único medio
INSERT INTO "pagos_chofer_medios" ("pago_id", "medio", "importe", "cuenta_id")
SELECT "id", "medio", "total", "cuenta_id" FROM "pagos_chofer";
