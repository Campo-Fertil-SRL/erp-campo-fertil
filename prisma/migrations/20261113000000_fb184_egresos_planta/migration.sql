-- FB-184: egresos de planta (aditiva: tablas nuevas)
-- CreateTable
CREATE TABLE "egresos_planta" (
    "id" SERIAL NOT NULL,
    "numero" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "romaneo" TEXT,
    "ctg" TEXT,
    "carta_porte" TEXT,
    "contrato" TEXT,
    "producto_id" INTEGER NOT NULL,
    "titular_id" INTEGER NOT NULL,
    "chofer" TEXT,
    "transporte" TEXT,
    "patente" TEXT,
    "destino" TEXT,
    "localidad" TEXT,
    "remitente_comercial" TEXT,
    "cupo" TEXT,
    "entregador" TEXT,
    "directo" BOOLEAN NOT NULL DEFAULT false,
    "kg_netos" INTEGER NOT NULL,
    "kg_declarados" INTEGER,
    "humedad" DECIMAL(5,2),
    "ph" DECIMAL(6,2),
    "observaciones" TEXT,
    "kg_descargados" INTEGER,
    "kg_aplicados" INTEGER,
    "humedad_descarga" DECIMAL(5,2),
    "ph_descarga" DECIMAL(6,2),
    "proteina" DECIMAL(6,2),
    "factor" DECIMAL(6,2),
    "obs_descarga" TEXT,
    "km" INTEGER,
    "tarifa_flete" DECIMAL(14,2),
    "neto_flete" DECIMAL(14,2),
    "iva_flete" DECIMAL(14,2),
    "total_flete" DECIMAL(14,2),
    "otros_flete" DECIMAL(14,2),
    "factura_flete" TEXT,
    "vto_factura_flete" DATE,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "usuario_id" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "egresos_planta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "egresos_planta_silos" (
    "id" SERIAL NOT NULL,
    "egreso_id" INTEGER NOT NULL,
    "silo_id" INTEGER NOT NULL,
    "kg" INTEGER NOT NULL,

    CONSTRAINT "egresos_planta_silos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "egresos_planta_numero_key" ON "egresos_planta"("numero");

-- CreateIndex
CREATE INDEX "egresos_planta_fecha_idx" ON "egresos_planta"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "egresos_planta_silos_egreso_id_silo_id_key" ON "egresos_planta_silos"("egreso_id", "silo_id");

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_carga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta" ADD CONSTRAINT "egresos_planta_titular_id_fkey" FOREIGN KEY ("titular_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta_silos" ADD CONSTRAINT "egresos_planta_silos_egreso_id_fkey" FOREIGN KEY ("egreso_id") REFERENCES "egresos_planta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "egresos_planta_silos" ADD CONSTRAINT "egresos_planta_silos_silo_id_fkey" FOREIGN KEY ("silo_id") REFERENCES "silos_planta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

