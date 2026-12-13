-- FB-409: los insumos del proveedor (urea, agua destilada…) quedan como movimiento del acopio (tipo INSUMO, sin litros)
-- vinculado al gasto del equipo que generan
ALTER TABLE "movimientos_acopio" ADD COLUMN     "gasto_flota_id" INTEGER;
CREATE UNIQUE INDEX "movimientos_acopio_gasto_flota_id_key" ON "movimientos_acopio"("gasto_flota_id");
