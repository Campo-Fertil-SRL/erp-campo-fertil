-- FB-288: categoría «Playa» de gastos de flota (para los gastos de playa de un viaje, cargados desde la caja). Solo
-- agrega la fila si no existe; no modifica ni borra nada.
INSERT INTO "categorias_gasto_flota" ("codigo", "nombre", "linea", "orden") VALUES ('PLAYA', 'Playa', 'otros', 55)
ON CONFLICT ("codigo") DO NOTHING;
