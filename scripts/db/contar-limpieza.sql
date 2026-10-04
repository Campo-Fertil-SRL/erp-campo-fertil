-- Cuenta lo que deja y lo que borra limpiar-dejar-maestros.sql (FB-060). Solo lee.
SELECT 'QUEDA' AS grupo, 'Choferes' AS que, count(*) FROM choferes
UNION ALL SELECT 'QUEDA', 'Unidades (tractor + acoplado)', count(*) FROM unidades
UNION ALL SELECT 'QUEDA', 'Tractores, acoplados y maquinaria', count(*) FROM equipos
UNION ALL SELECT 'QUEDA', 'Campos', count(*) FROM campos
UNION ALL SELECT 'QUEDA', 'Lotes', count(*) FROM lotes
UNION ALL SELECT 'QUEDA', 'Ingenieros agrónomos', count(*) FROM agronomos
UNION ALL SELECT 'QUEDA', 'Documentos y vencimientos', count(*) FROM documentos
UNION ALL SELECT 'QUEDA', 'Usuarios', count(*) FROM usuarios
UNION ALL SELECT 'BORRA', 'Viajes', count(*) FROM viajes
UNION ALL SELECT 'BORRA', 'Liquidaciones de choferes', count(*) FROM liquidaciones
UNION ALL SELECT 'BORRA', 'Adelantos, ajustes y pagos a choferes', (SELECT count(*) FROM adelantos_chofer) + (SELECT count(*) FROM ajustes_chofer) + (SELECT count(*) FROM pagos_chofer)
UNION ALL SELECT 'BORRA', 'Clientes', count(*) FROM clientes
UNION ALL SELECT 'BORRA', 'Tarifas', count(*) FROM tarifas
UNION ALL SELECT 'BORRA', 'Facturas y cobranzas de clientes', (SELECT count(*) FROM comprobantes_clientes) + (SELECT count(*) FROM cobranzas)
UNION ALL SELECT 'BORRA', 'Proveedores', count(*) FROM proveedores
UNION ALL SELECT 'BORRA', 'Facturas y pagos a proveedores', (SELECT count(*) FROM comprobantes_proveedores) + (SELECT count(*) FROM pagos)
UNION ALL SELECT 'BORRA', 'Movimientos de caja y banco', count(*) FROM movimientos_tesoreria
UNION ALL SELECT 'BORRA', 'Artículos, compras y stock', (SELECT count(*) FROM articulos) + (SELECT count(*) FROM ordenes_compra) + (SELECT count(*) FROM recepciones) + (SELECT count(*) FROM movimientos_stock)
UNION ALL SELECT 'BORRA', 'Combustible, gastos de flota, mantenimientos y cubiertas', (SELECT count(*) FROM cargas_combustible) + (SELECT count(*) FROM gastos_flota) + (SELECT count(*) FROM mantenimientos) + (SELECT count(*) FROM cubiertas)
UNION ALL SELECT 'BORRA', 'Siembras, labores, cosechas y gastos agrícolas', (SELECT count(*) FROM siembras) + (SELECT count(*) FROM labores) + (SELECT count(*) FROM cosechas) + (SELECT count(*) FROM gastos_agricolas)
UNION ALL SELECT 'BORRA', 'Reglas de comisión de un cliente puntual', count(*) FROM reglas_comision_chofer WHERE cliente_id IS NOT NULL;
