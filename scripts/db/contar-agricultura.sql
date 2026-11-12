-- Cuenta lo que borra limpiar-agricultura.sql (FB-075). Solo lee.
SELECT 'BORRA' AS grupo, 'Campos' AS que, count(*) FROM campos
UNION ALL SELECT 'BORRA', 'Lotes', count(*) FROM lotes
UNION ALL SELECT 'BORRA', 'Siembras', count(*) FROM siembras
UNION ALL SELECT 'BORRA', 'Cosechas', count(*) FROM cosechas
UNION ALL SELECT 'BORRA', 'Labores', count(*) FROM labores
UNION ALL SELECT 'BORRA', 'Gastos agrícolas', count(*) FROM gastos_agricolas
UNION ALL SELECT 'BORRA', 'Usos ganaderos', count(*) FROM usos_ganaderos
UNION ALL SELECT 'BORRA', 'Comisiones agrícolas calculadas', count(*) FROM comisiones_agricolas
UNION ALL SELECT 'BORRA', 'Pagos del arrendamiento', count(*) FROM pagos_arrendamiento
UNION ALL SELECT 'BORRA', 'Contratos de arrendamiento', count(*) FROM contratos_arrendamiento
UNION ALL SELECT 'QUEDA', 'Ingenieros agrónomos', count(*) FROM agronomos
UNION ALL SELECT 'QUEDA', 'Campañas', count(*) FROM campanias
UNION ALL SELECT 'QUEDA', 'Viajes (todos se conservan)', count(*) FROM viajes
UNION ALL SELECT 'QUEDA', 'Viajes que pierden el vínculo con campo/lote/cosecha', count(*) FROM viajes WHERE campo_id IS NOT NULL OR lote_id IS NOT NULL OR cosecha_id IS NOT NULL;
