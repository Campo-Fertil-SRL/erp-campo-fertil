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
| `fb076-079.test.ts` | Cambio de tarifas de un viaje finalizado (importes recalculados, auditoría, chofer ≤ cliente, bloqueo por liquidación); secciones por usuario (deshabilitar quita todo, habilitar da lo del rol o solo ver, Finanzas no aparece); Ganadería con menú y permiso propios y su costo del campo |
| `modulos-deshabilitados-fb082.test.ts` | Finanzas no se otorga ni al administrador ni por permiso propio; pagos a choferes sigue; el grupo Finanzas del menú queda vacío |
| `resultado-camiones-fb081.test.ts` | Meses, amortización que se repite hasta que cambia, categorías y tipos de gasto; estado de resultados de la flota (facturación solo a terceros, sueldos sin viajes, acoplado al tractor, litros/km) y por camión; importación de gastos con N° de factura sin duplicar |
| `campos-arrendamiento-fb080.test.ts` | Cotización del último día hábil y límite de días; valuación en USD, pesos y quintales; lectura del dólar y de la pizarra (con «S/C»); reparto automático (500 ha: 25 % / 75 %, ha sin usar) y dos cosechas en el mismo lote; importación de campos (arrendamiento, propio estimado, errores) y de lotes por campaña sin duplicar; pagos al día del pago, pendiente a la última cotización y costo por lote |
| `lotes-periodo-fb019.test.ts` | Límites del ciclo y período de cada siembra (sin fechas, con fecha estimada, cosechada); pico de ocupación en el tiempo; lote con ganado que pasa a soja en enero (bloqueado hasta cargar el fin del ganado); trigo y soja de segunda en el mismo ciclo (tras la cosecha); validaciones del ganado y de la fecha de liberación; alertas de ganado terminado sin cultivo y de siembra planificada vencida |
| `planilla-carga-fb023.test.ts` | La planilla tiene instrucciones, todas las hojas con sus títulos y las fichas incompletas; las hojas de campos y de lotes por campaña traen lo cargado y reimportarlas no duplica (FB-080); cada hoja trae lo cargado con lo que falta y reimportarla solo completa lo vacío (sin pisar, sin duplicar, sin permiso de edición no completa); cada módulo toma su hoja del archivo completado (fila de ayuda ignorada, números de fila reales), aviso si falta la hoja, Excel común leído desde la primera hoja |
| `viajes-integracion.test.ts` (FB-026) | El N° de CTG / remito se guarda limpio, se busca por parte del número, se cambia y se borra |
| `viajes-ejemplo.test.ts` (FB-028) | Actualizar montos: el % y el sueldo fijo cargados después de liquidar recalculan viajes (auditados) y la liquidación en Borrador; sin cambios no toca nada; revisada no se actualiza |
| `viajes-integracion.test.ts` (FB-031) | Estado automático: Pendiente → En viaje con el equipo → Finalizado con la descarga (pide origen), equipos Disponibles y viaje cerrado |
| `liquidaciones.test.ts` (FB-033) | El viaje guarda la tarifa del chofer (monto) y la liquidación aplica el % de la ficha vigente al liquidar; una vez liquidada no cambia; sin % = 0 |
| `cuenta-corriente-choferes.test.ts` (FB-030) | Liquidación sin adelantos; adelantos y ajustes en la cuenta corriente; orden de pago eligiendo qué pagar (no negativa, sin pagar dos veces, con salida de banco y PDF); anulación que devuelve todo a pendiente; liquidación pagada antes cuenta su pago; filtro con saldo anterior; talonarios (numeración propia, próximo número solo hacia adelante, liquidación desde el talonario) |
| `cuenta-corriente-choferes.test.ts` (FB-034) | Pendiente de liquidar (viajes, comisión estimada, borradores); la liquidación en borrador no cuenta, la revisada sí y se paga |
| `viajes-integracion.test.ts` (FB-036) | Retorno previsto: obligatorio responder, destino obligatorio, origen por defecto el destino; «sin retorno» limpia origen y destino |
| `viajes-integracion.test.ts` (FB-039) | El retorno sale con el mismo equipo con la ida en viaje; un tercer viaje no; cada uno se finaliza con su descarga y el equipo queda libre recién al terminar el último |
| `viajes-integracion.test.ts` (FB-041) | Retorno sin toneladas de origen = Pendiente; la ida descarga y el equipo sigue En viaje y bloqueado; con toneladas de origen En viaje; con descarga Finalizado y equipo Disponible |
| `cuenta-corriente-choferes.test.ts` (FB-040) | La revisada figura en la cuenta pero no se puede pagar; aprobada, sí. Revisar y aprobar son permisos distintos (Logística revisa, no aprueba) |
| `campos-fb017.test.ts` (FB-043) | 717 ha repetidas en 7 lotes = superficie del campo (no 5.019); lotes distintos o iguales que suman lo sembrado se respetan; columnas «Ha campo»/«Ha lote»; corrección de lo ya importado solo en los elegidos, idempotente, sin tocar un campo legítimo |
| `vistas-fb046.test.ts` | Configuración validada; vistas por usuario, preferida al entrar (con filtros), nombre único, compartir con permiso y auditado, cascada al borrar, parámetros fijos de Flota |
| `viajes-integracion.test.ts` (FB-047/048) | Retorno automático Pendiente con mismo equipo, sin duplicar, acompaña el destino; En viaje con t de origen; cancelado → Retorno anulado y no se recrea; tarifa del chofer mayor rechazada (misma y distinta modalidad) |
| `viajes-integracion.test.ts` (FB-052/053) | Mercadería propia por lote: el campo sale del lote, cosecha de otro lote rechazada, la activa se propone; viajes de la propia empresa no aparecen para facturar y no se pueden facturar |
| `fb086-087.test.ts` | Monto pagado: menor que lo elegido se rechaza; de más queda como adelanto pendiente (saldo en contra), se descuenta en el próximo pago y no se anula suelto; la orden no se anula si su diferencia ya se descontó en otra; anular devuelve todo; sin diferencia, igual que antes |
| `demo-fb055.test.ts` | Un usuario demo por rol (claves hasheadas, idempotente, se desactivan al borrar la demo); la carga automática solo procede con la base vacía |
| `integracion.test.ts` | Login, sesiones, bloqueo, usuario inactivo; último administrador; permisos por rol; ABM con auditoría de diferencias; duplicados; relaciones filtradas; historial de estados |

## Verificación del entorno de pruebas online (FB-055)

Antes de publicar, en una base PostgreSQL **vacía** (como Neon la primera vez) se corre `scripts/netlify/preparar-base.mjs`:
migraciones + catálogos + datos demo (30 viajes, 5 usuarios demo); una segunda corrida no carga nada (la base ya tiene datos);
en una vista previa sin base propia no migra. Se prueba `backup-db.sh` → `restore-db.sh` en otra base (mismo contenido) y que
un archivo incompleto se rechace. Las reglas de ahorro de `ignorar-build.sh` se prueban con un repositorio de juguete
(docs → no construye; código en producción sin versión → no; versión nueva → sí; `[online]` → sí; vista previa → sí).

## Prueba de humo en navegador

Antes de cada entrega se recorre la app con Playwright: login (fallido y correcto), alta de
campo/lote/campaña/cliente/chofer/camión con sus validaciones, cambio de estado, patente
duplicada, alertas del dashboard, exportación CSV, alta de usuario, auditoría, y que un
usuario **Consulta** no pueda crear ni entrar a Usuarios. Etapa 2: cotización en vivo, ciclo completo de un viaje con gastos y margen, retornos, exportación y app del chofer en celular (y que el chofer no acceda al listado general ni exporte). FB-008: logo y tipografía, flota con solapas, equipo con tractor ya usado, chofer con sueldo fijo + comisión, viaje con t origen/destino, equipo, tarifas y mercadería propia, retorno vinculado, viaje con fletero, campo con lotes y cultivos, campañas por producto, importación de clientes con errores por fila, vista en celular. Etapa 10: las 48 pantallas del menú en escritorio y celular (tiempo, errores y desborde horizontal), Mi cuenta (cambio de contraseña que cierra la otra sesión), backups (lista, descarga, intento de leer otro archivo rechazado), auditoría con filtro de seguridad y CSV, página no encontrada; backup automático real contra PostgreSQL (creación, verificación, retención, copia externa, error informado) y restauración del backup en una base vacía con los mismos datos; rendimiento con 5 años de datos simulados (`npm run medir:rendimiento`). En GitHub Actions el entorno Docker completo verifica además el backup automático y su restauración. FB-030: circuito completo en el navegador (liquidar, revisar, aprobar, adelanto, ajuste, pagar eligiendo, orden de pago y PDF, talonarios). FB-031/032: ficha del viaje sin resumen económico ni «Avanzar», tablero de transporte en escritorio y celular (sin desborde). FB-025/026: las 49 pantallas en escritorio y celular con la letra más grande (sin desbordes ni errores), menú plegable recordado al recargar, logo en el menú y en el ingreso, campo CTG en el alta de viaje. FB-024: planilla con lo cargado (celdas en amarillo y «Le falta»), completada e importada en Clientes (nuevo, completa y sin cambios); todas las hojas reimportadas sin cambios ni errores sobre la base de desarrollo. FB-023: descarga de la planilla desde Configuración, completada con otra herramienta (openpyxl) e importada en Proveedores y en Campos y lotes. Etapa 9: dashboard con gráficos y tooltip, centro de alertas, los 18 reportes con filtros, descarga CSV y PDF, vista en celular sin desbordes. También se prueba el entorno Docker completo con los scripts (iniciar, detener, backup, restaurar, diagnosticar, guardia de actualizar).

## Importar viajes (FB-061)
- `tests/importar-viajes-fb061.test.ts`: kilos → toneladas, fechas, búsqueda del chofer; vista previa (unidad del chofer, importe, avisos, errores, filas de total); confirmación (Finalizado/Pendiente, lugares sin especificar, clientes nuevos para revisar, sin duplicar al reimportar, completar la unidad después) y liquidación de julio con viajes importados.

## Regresión

Cada etapa nueva corre todas las pruebas anteriores antes de desplegarse. Si algo se rompe,
se restaura primero la funcionalidad afectada.
