# Pruebas

## Automáticas (`npm test`)

Vitest. La base de pruebas se prepara sola (`tests/global-setup.ts`: migraciones + seed) y
**debe** llamarse con "test" en el nombre (`TEST_DATABASE_URL`, por defecto `erp_test` local).
GitHub Actions corre tipos + pruebas + build en cada push (`.github/workflows/ci.yml`).

| Archivo | Cubre |
|---|---|
| `validaciones.test.ts` | CUIT, números en formato argentino, campañas, patentes, CSV, días a vencimiento |
| `entidades.test.ts` | Coherencia de definiciones/permisos; reglas de campos, lotes, choferes, campañas; opciones inválidas; campos solo-alta |
| `flota.test.ts` | Cálculo de días parado por ventana |
| `viajes-calculos.test.ts` | Resolución de tarifas (especificidad, vigencia), importes, comisión, transiciones, margen, circuito, km, recorridos excesivos |
| `viajes-integracion.test.ts` | Equipo completo (tractor + acoplado), tarifas cliente/fletero/chofer en el viaje, equipo de tercero, mercadería propia, sugerencia de tarifas, superposición de equipos y choferes, toneladas origen/destino, estados con sincronización, gastos anulables, retorno como viaje vinculado y alerta |
| `permisos-usuario.test.ts` | Permisos efectivos (rol ± excepciones), módulos/ítems, guardado de diferencias, restricciones |
| `agro-calculos.test.ts` | Prorrateo exacto por ha/producción/%/manual, rendimiento, costo promedio, escalas, resultado de siembra |
| `agro-integracion.test.ts` | Siembras y cosechas, stock y labores con consumo/devolución, gastos prorrateados, resultado completo con transporte propio y contratado, comisiones con snapshot |
| `liquidaciones.test.ts` | Regla más específica, cálculo por base, tarifa del chofer guardada en el viaje, sueldo fijo + comisión, total con viáticos/adicionales/descuentos/adelantos, no liquidar dos veces, estados, anulación que libera, PDF |
| `flota-etapa5.test.ts` | Consumo tanque lleno a tanque lleno y anormales, niveles de vencimiento, próximo service, costo por km de cubiertas; cargas (odómetro, km del equipo, anulación, combustible en el resultado del viaje), mantenimiento con repuestos del stock y anulación, ciclo de cubiertas, documentos y tablero de vencimientos |
| `fb008.test.ts` | Campañas por producto, varios cultivos por lote sin superar la superficie, tractor/acoplado en un solo equipo, sueldo fijo obligatorio, orígenes/destinos precargados |
| `importacion.test.ts` | Lectura de CSV y Excel, plantilla, validación por fila (opciones, relaciones, repetidos), confirmación revalidada y auditada |
| `compras-etapa6.test.ts` | Totales e IVA, circuito de estados con permisos, edición solo en borrador, recepción parcial y total sin pasarse de lo pedido, stock solo al recibir y a precio de la orden, cubiertas individualizadas sin doble conteo, cerrar/cancelar, qué comprar, transferencias y bajas, reglas del catálogo de artículos |
| `finanzas-etapa7.test.ts` | Totales y numeración, letra por condición fiscal, medios, cuenta corriente (saldo anterior + débitos − créditos), tramos de vencimiento; facturar viajes una sola vez y liberarlos al anular; cobranza con varios medios, imputación parcial, saldo a cuenta e imputación posterior, anulación; NC asociada; facturas de proveedor sin duplicar, vinculadas a la orden de compra; pagos, anticipos; transferencias y gastos de caja/banco |
| `costos-etapa8.test.ts` | Reparto sin perder centavos, sueldo prorrateado, km por odómetro; rentabilidad de camiones con acoplado y chofer, costo completo de cada viaje (suma exacta), agrupado por cliente/chofer/circuito/fletero; estado de resultados sin duplicar (fletes internos, estructura por centro de costo); factura de orden de compra no es gasto; maquinaria por ha |
| `reportes-etapa9.test.ts` | Variación porcentual, filtros desde la URL y obligatorios, formato de celdas, CSV con coma decimal y totales, PDF de varias páginas; reportes de viajes, rentabilidad, combustible, stock valorizado y comparativo mensual con datos; todos los reportes se generan sin error; alertas según permisos |
| `seguridad-etapa10.test.ts` | Revisión automática del código: toda acción de servidor y todo endpoint exigen sesión y permiso; encabezados de seguridad; límite de intentos por conexión; ingresos fallidos auditados sin la contraseña; cambio de la propia contraseña (validaciones y cierre de otras sesiones); cerrar otras sesiones; nombres de backup válidos (sin rutas), estado del backup automático, evaluación de la situación y lectura de la carpeta; filtros de auditoría |
| `viajes-ejemplo.test.ts` | Viajes de ejemplo (FB-016): 4 por chofer con la comisión de su regla, ficha o sueldo fijo, sin tocar el estado de los camiones ni duplicarse; aviso de datos faltantes; se liquidan y se borran solo tras anular la liquidación, sin tocar viajes reales |
| `campos-fb017.test.ts` | Separación campo/lote, ganado, ciclo vigente; la planilla real (columnas sin título → 1 campo, 8 lotes, 7 con trigo, 1 con 400 ha de ganado, agrónomo) y reimportación sin duplicar; datos incompletos marcados y lote con cultivo + ganado; un error no guarda nada; las ha con ganado no se siembran; comisión del agrónomo tras la cosecha (regla propia, solo sus campos, sin duplicar) |
| `lotes-periodo-fb019.test.ts` | Límites del ciclo y período de cada siembra (sin fechas, con fecha estimada, cosechada); pico de ocupación en el tiempo; lote con ganado que pasa a soja en enero (bloqueado hasta cargar el fin del ganado); trigo y soja de segunda en el mismo ciclo (tras la cosecha); validaciones del ganado y de la fecha de liberación; alertas de ganado terminado sin cultivo y de siembra planificada vencida |
| `planilla-carga-fb023.test.ts` | La planilla tiene instrucciones, todas las hojas con sus títulos y las fichas incompletas; la hoja de campos y lotes trae lo cargado y reimportarla no duplica; cada hoja trae lo cargado con lo que falta y reimportarla solo completa lo vacío (sin pisar, sin duplicar, sin permiso de edición no completa); cada módulo toma su hoja del archivo completado (fila de ayuda ignorada, números de fila reales), aviso si falta la hoja, Excel común leído desde la primera hoja |
| `viajes-integracion.test.ts` (FB-026) | El N° de CTG / remito se guarda limpio, se busca por parte del número, se cambia y se borra |
| `viajes-ejemplo.test.ts` (FB-028) | Actualizar montos: el % y el sueldo fijo cargados después de liquidar recalculan viajes (auditados) y la liquidación en Borrador; sin cambios no toca nada; revisada no se actualiza |
| `integracion.test.ts` | Login, sesiones, bloqueo, usuario inactivo; último administrador; permisos por rol; ABM con auditoría de diferencias; duplicados; relaciones filtradas; historial de estados |

## Prueba de humo en navegador

Antes de cada entrega se recorre la app con Playwright: login (fallido y correcto), alta de
campo/lote/campaña/cliente/chofer/camión con sus validaciones, cambio de estado, patente
duplicada, alertas del dashboard, exportación CSV, alta de usuario, auditoría, y que un
usuario **Consulta** no pueda crear ni entrar a Usuarios. Etapa 2: cotización en vivo, ciclo completo de un viaje con gastos y margen, retornos, exportación y app del chofer en celular (y que el chofer no acceda al listado general ni exporte). FB-008: logo y tipografía, flota con solapas, equipo con tractor ya usado, chofer con sueldo fijo + comisión, viaje con t origen/destino, equipo, tarifas y mercadería propia, retorno vinculado, viaje con fletero, campo con lotes y cultivos, campañas por producto, importación de clientes con errores por fila, vista en celular. Etapa 10: las 48 pantallas del menú en escritorio y celular (tiempo, errores y desborde horizontal), Mi cuenta (cambio de contraseña que cierra la otra sesión), backups (lista, descarga, intento de leer otro archivo rechazado), auditoría con filtro de seguridad y CSV, página no encontrada; backup automático real contra PostgreSQL (creación, verificación, retención, copia externa, error informado) y restauración del backup en una base vacía con los mismos datos; rendimiento con 5 años de datos simulados (`npm run medir:rendimiento`). En GitHub Actions el entorno Docker completo verifica además el backup automático y su restauración. FB-025/026: las 49 pantallas en escritorio y celular con la letra más grande (sin desbordes ni errores), menú plegable recordado al recargar, logo en el menú y en el ingreso, campo CTG en el alta de viaje. FB-024: planilla con lo cargado (celdas en amarillo y «Le falta»), completada e importada en Clientes (nuevo, completa y sin cambios); todas las hojas reimportadas sin cambios ni errores sobre la base de desarrollo. FB-023: descarga de la planilla desde Configuración, completada con otra herramienta (openpyxl) e importada en Proveedores y en Campos y lotes. Etapa 9: dashboard con gráficos y tooltip, centro de alertas, los 18 reportes con filtros, descarga CSV y PDF, vista en celular sin desbordes. También se prueba el entorno Docker completo con los scripts (iniciar, detener, backup, restaurar, diagnosticar, guardia de actualizar).

## Regresión

Cada etapa nueva corre todas las pruebas anteriores antes de desplegarse. Si algo se rompe,
se restaura primero la funcionalidad afectada.
