-- Etapa 10: índices para consultas por fecha, cliente, chofer, proveedor y viaje (solo agrega índices; no modifica datos).
-- CreateIndex
CREATE INDEX "cargas_combustible_fecha_idx" ON "cargas_combustible"("fecha");

-- CreateIndex
CREATE INDEX "cargas_combustible_viaje_id_idx" ON "cargas_combustible"("viaje_id");

-- CreateIndex
CREATE INDEX "cargas_combustible_labor_id_idx" ON "cargas_combustible"("labor_id");

-- CreateIndex
CREATE INDEX "cobranzas_cliente_id_fecha_idx" ON "cobranzas"("cliente_id", "fecha");

-- CreateIndex
CREATE INDEX "comprobantes_proveedores_fecha_idx" ON "comprobantes_proveedores"("fecha");

-- CreateIndex
CREATE INDEX "cosechas_siembra_id_idx" ON "cosechas"("siembra_id");

-- CreateIndex
CREATE INDEX "cosechas_fecha_idx" ON "cosechas"("fecha");

-- CreateIndex
CREATE INDEX "gastos_agricolas_campania_id_idx" ON "gastos_agricolas"("campania_id");

-- CreateIndex
CREATE INDEX "gastos_agricolas_fecha_idx" ON "gastos_agricolas"("fecha");

-- CreateIndex
CREATE INDEX "gastos_flota_equipo_id_fecha_idx" ON "gastos_flota"("equipo_id", "fecha");

-- CreateIndex
CREATE INDEX "gastos_flota_viaje_id_idx" ON "gastos_flota"("viaje_id");

-- CreateIndex
CREATE INDEX "labores_fecha_idx" ON "labores"("fecha");

-- CreateIndex
CREATE INDEX "labores_siembra_id_idx" ON "labores"("siembra_id");

-- CreateIndex
CREATE INDEX "liquidaciones_chofer_id_idx" ON "liquidaciones"("chofer_id");

-- CreateIndex
CREATE INDEX "mantenimientos_fecha_idx" ON "mantenimientos"("fecha");

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_fecha_idx" ON "movimientos_tesoreria"("fecha");

-- CreateIndex
CREATE INDEX "ordenes_compra_fecha_idx" ON "ordenes_compra"("fecha");

-- CreateIndex
CREATE INDEX "pagos_proveedor_id_fecha_idx" ON "pagos"("proveedor_id", "fecha");

-- CreateIndex
CREATE INDEX "viajes_cliente_id_fecha_idx" ON "viajes"("cliente_id", "fecha");

-- CreateIndex
CREATE INDEX "viajes_chofer_id_fecha_idx" ON "viajes"("chofer_id", "fecha");

-- CreateIndex
CREATE INDEX "viajes_liquidacion_id_idx" ON "viajes"("liquidacion_id");

-- CreateIndex
CREATE INDEX "viajes_factura_id_idx" ON "viajes"("factura_id");

