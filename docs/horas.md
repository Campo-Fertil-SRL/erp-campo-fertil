# Registro de horas reales

Tiempo medido con el reloj del entorno de desarrollo (hora **UTC**; Argentina = UTC−3).

Se separa en dos modos (FB-005):
- **Autónomo**: Claude trabaja solo, ejecutando (programar, correr pruebas, construir, configurar), sin intercambio con la usuaria.
- **Interactivo**: tiempo de ida y vuelta con la usuaria (analizar sus pedidos y feedback, preguntar, responder, guiarla).

Dentro de cada modo se indica la categoría (FB-003): Desarrollo · Correcciones · Pruebas automáticas · Despliegue/configuración.
La **espera** (Claude sin trabajar, esperando una acción de la usuaria) no se suma.

Desde el 27/09 16:02 UTC, a pedido de la usuaria, se registra aparte su tiempo de **carga y adaptación de datos** (modo **Usuaria**): es tiempo del proyecto, pero no de Claude. Se toma desde que avisa que empieza hasta que avisa que importó (reloj real). Desde el 28/09 00:24 UTC también se registra su tiempo de **pruebas y consultas** del sistema, hasta que avise que terminó.

## Resumen acumulado

| Modo | Desarrollo | Correcciones | Pruebas autom. | Despliegue/config. | Total |
|---|---|---|---|---|---|
| **Autónomo** | 2 h 52 m | 0 h 11 m | 1 h 40 m | 0 h 40 m | **5 h 23 m** |
| **Interactivo** | 20 h 24 m | 8 h 21 m | — | 7 h 00 m | **35 h 45 m** |
| **Total trabajo** | | | | | **41 h 08 m** |
| **Usuaria: carga de datos** | | | | | **8 h 50 m** |
| **Usuaria: pruebas y consultas** | | | | | en curso desde el 28/09 00:24 |
| Espera (no contabilizada) | | | | | 0 h 17 m + tiempo de pruebas de la usuaria |

## Detalle

| Fecha | Inicio | Fin | Duración | Modo | Categoría | Etapa | Actividad |
|---|---|---|---|---|---|---|---|
| 2026-09-25 | 22:50 | 22:53 | 0 h 03 m | Interactivo | Despliegue/config. | — | Análisis del pedido, preguntas (ubicación, autonomía), intento de crear repo |
| 2026-09-25 | 22:53 | 22:55 | (0 h 02 m) | Espera | — | — | Usuaria crea el repositorio |
| 2026-09-25 | 22:55 | 22:56 | 0 h 01 m | Interactivo | Despliegue/config. | — | Verificación del repo y commit inicial |
| 2026-09-25 | 22:56 | 22:58 | (0 h 02 m) | Espera | — | — | Esperando confirmación para empezar |
| 2026-09-25 | 22:58 | 23:14 | 0 h 16 m | Autónomo | Desarrollo | 0 + 1 | Arquitectura, modelo de datos, auth, 11 módulos, UI |
| 2026-09-25 | 23:14 | 23:17 | 0 h 03 m | Autónomo | Correcciones | 1 | Formularios que se vaciaban tras un error; duplicados |
| 2026-09-25 | 23:17 | 23:20 | 0 h 03 m | Autónomo | Pruebas automáticas | 1 | 37 pruebas + 23 controles en navegador |
| 2026-09-25 | 23:20 | 23:21 | 0 h 01 m | Interactivo | Despliegue/config. | 1 | Entrega de Etapa 1 e instrucciones |
| 2026-09-25 | 23:23 | 23:31 | 0 h 08 m | Autónomo | Desarrollo | 2 | Modelo de viajes, tarifas, zonas, retornos |
| 2026-09-25 | 23:31 | 23:32 | 0 h 01 m | Interactivo | Despliegue/config. | — | Análisis del cambio de estrategia (FB-002) |
| 2026-09-25 | 23:32 | 23:40 | 0 h 08 m | Autónomo | Despliegue/config. | — | Entorno local Docker, compose de producción, scripts de Windows |
| 2026-09-25 | 23:40 | 23:44 | 0 h 04 m | Autónomo | Pruebas automáticas | — | Stack Docker + scripts + navegador sobre Docker |
| 2026-09-25 | 23:44 | 23:48 | 0 h 04 m | Autónomo | Despliegue/config. | — | Documentación de despliegue/migración, CI con Docker |
| 2026-09-25 | 23:48 | 23:49 | 0 h 01 m | Autónomo | Despliegue/config. | 2 | Integración del entorno local en Etapa 2 |
| 2026-09-25 | 23:49 | 23:51 | 0 h 02 m | Autónomo | Desarrollo | 2 | Pantallas de viajes, retornos, app del chofer, dashboard |
| 2026-09-25 | 23:51 | 23:52 | 0 h 01 m | Autónomo | Pruebas automáticas | 2 | 21 pruebas nuevas |
| 2026-09-25 | 23:52 | 23:53 | 0 h 01 m | Autónomo | Desarrollo | 2 | Datos demo con 30 viajes |
| 2026-09-25 | 23:53 | 23:55 | 0 h 02 m | Autónomo | Pruebas automáticas | 2 | Navegador Etapa 2 + regresión Etapa 1 |
| 2026-09-25 | 23:55 | 23:57 | 0 h 02 m | Autónomo | Correcciones | 2 | Hora 24 h, menú del chofer, umbral de alerta |
| 2026-09-25 | 23:56 | 23:58 | 0 h 02 m | Interactivo | Despliegue/config. | 1 | Pedido de la usuaria: instrucciones para probar la Etapa 1 |
| 2026-09-26 | 00:02 | 00:03 | 0 h 01 m | Autónomo | Pruebas automáticas | 2 | Verificación de CI v0.2.0 (verde) |
| 2026-09-26 | 00:03 | 00:06 | 0 h 03 m | Interactivo | Correcciones | — | FB-004 (Docker no encontrado) y FB-005 (horas); scripts corregidos y probados |
| 2026-09-26 | 00:06 | 00:08 | 0 h 02 m | Interactivo | Despliegue/config. | 1 | Publicación v0.2.1 y guía para ingresar |
| 2026-09-26 | 00:08 | 00:15 | 0 h 07 m | Interactivo | Correcciones | 1 | Resultado de PREPARAR en la PC: Docker Desktop no encontrado → búsqueda ampliada y reinstalación automática (v0.2.2) |
| 2026-09-26 | 00:15 | 00:28 | (0 h 13 m) | Espera | — | — | Usuaria prueba la instalación |
| 2026-09-26 | 00:28 | 00:33 | 0 h 05 m | Autónomo | Desarrollo | 3 | Permisos por usuario por módulo e ítem (FB-007) |
| 2026-09-26 | 00:33 | 00:42 | 0 h 09 m | Autónomo | Desarrollo | 3 | Modelo y servicios de agricultura, stock, labores, cosechas, gastos, rendimientos, comisiones; pantallas |
| 2026-09-26 | 00:42 | 00:44 | 0 h 02 m | Autónomo | Pruebas automáticas | 3 | 15 pruebas nuevas (73 en total) |
| 2026-09-26 | 00:44 | 00:45 | 0 h 02 m | Autónomo | Desarrollo | 3 | Datos demo de agricultura |
| 2026-09-26 | 00:45 | 00:46 | 0 h 01 m | Autónomo | Correcciones | 3 | Stock inicial demo insuficiente |
| 2026-09-26 | 00:46 | 00:49 | 0 h 03 m | Autónomo | Pruebas automáticas | 3 | 14 controles en navegador + regresión Etapas 1 y 2 |
| 2026-09-26 | 00:49 | 00:51 | 0 h 02 m | Autónomo | Despliegue/config. | 3 | Documentación, versión 0.3.0, publicación |
| 2026-09-26 | 00:55 | 01:02 | 0 h 07 m | Autónomo | Desarrollo | 4 | Reglas de comisión, liquidaciones, adelantos, PDF, pantallas, app del chofer |
| 2026-09-26 | 01:02 | 01:03 | 0 h 01 m | Autónomo | Pruebas automáticas | 4 | 5 pruebas nuevas (78) + 13 controles en navegador |
| 2026-09-26 | 01:03 | 01:04 | 0 h 01 m | Autónomo | Desarrollo | 4 | Datos demo de liquidaciones |
| 2026-09-26 | 01:04 | 01:06 | 0 h 02 m | Autónomo | Correcciones | 4 | Consultas en paralelo dentro de transacciones; diseño y caracteres del PDF |
| 2026-09-26 | 01:06 | 01:07 | 0 h 01 m | Autónomo | Pruebas automáticas | 4 | Regresión Etapas 1, 2 y 3 |
| 2026-09-26 | 01:07 | 01:08 | 0 h 01 m | Autónomo | Despliegue/config. | 4 | Documentación, versión 0.4.0, publicación |
| 2026-09-26 | 01:15 | 01:19 | 0 h 04 m | Autónomo | Desarrollo | 5 | Modelo de flota y librerías de combustible, mantenimiento, cubiertas y vencimientos (en pausa por FB-008) |
| 2026-09-26 | 01:19 | 01:22 | 0 h 03 m | Interactivo | Desarrollo | — | Análisis de FB-008 y de la guía de marca Campo Fértil |
| 2026-09-26 | 01:22 | 01:28 | 0 h 06 m | Interactivo | Correcciones | — | FB-009: actualizador con carpeta ZIP; simulación y prueba |
| 2026-09-26 | 01:28 | 01:29 | 0 h 01 m | Interactivo | Despliegue/config. | — | Publicación v0.4.1 |
| 2026-09-26 | 01:29 | 01:47 | 0 h 18 m | Autónomo | Desarrollo | — | FB-008: marca Campo Fértil, migración, viajes (equipo completo, t origen/destino, tarifas en el viaje, mercadería propia, retornos), flota en una pantalla, choferes con sueldo fijo + comisión, campos con lotes y cultivos, campañas por producto, lugares precargados, importación de maestros |
| 2026-09-26 | 01:47 | 01:54 | 0 h 07 m | Autónomo | Pruebas automáticas | — | Pruebas nuevas y actualizadas (92 en total) + recorrido completo en navegador |
| 2026-09-26 | 01:54 | 01:55 | 0 h 01 m | Autónomo | Correcciones | — | Tablero sin km, rinde vacío antes de cosechar, alerta de retorno solo para equipos propios |
| 2026-09-26 | 01:55 | 01:58 | 0 h 03 m | Autónomo | Despliegue/config. | — | Documentación, versión 0.4.2, publicación |
| 2026-09-26 | 11:24 | 11:35 | 0 h 11 m | Autónomo | Desarrollo | 5 | Retomada a pedido de la usuaria: permisos, maestros (repuestos, documentos, gastos), pantallas de combustible, mantenimiento, cubiertas y vencimientos, costos por equipo, combustible en viajes y agro, app del chofer, alertas, datos demo |
| 2026-09-26 | 11:35 | 11:39 | 0 h 04 m | Autónomo | Pruebas automáticas | 5 | 8 pruebas nuevas (100 en total) + recorrido en navegador |
| 2026-09-26 | 11:39 | 11:41 | 0 h 02 m | Autónomo | Correcciones | 5 | Formularios que perdían lo escrito tras un error; días en services por km |
| 2026-09-26 | 11:41 | 11:43 | 0 h 02 m | Autónomo | Despliegue/config. | 5 | Documentación, versión 0.5.0, publicación |
| 2026-09-26 | 12:06 | 12:12 | 0 h 06 m | Interactivo | Correcciones | 5 | FB-010: campos obligatorios de tractores/acoplados, interno y tipo automáticos, ficha incompleta, importación combinada; pruebas (103) y navegador |
| 2026-09-26 | 12:12 | 12:13 | 0 h 01 m | Interactivo | Despliegue/config. | 5 | Publicación v0.5.1 |
| 2026-09-26 | 12:14 | 12:27 | 0 h 13 m | Interactivo | Correcciones | 5 | FB-011: diagnóstico de edición de choferes, buscador con alta rápida, fichas incompletas, toneladas 4 decimales, equipo ↔ chofer; pruebas (105) y navegador |
| 2026-09-26 | 12:27 | 12:28 | 0 h 01 m | Interactivo | Despliegue/config. | 5 | Publicación v0.5.2 |
| 2026-09-26 | 12:28 | 12:31 | 0 h 03 m | Interactivo | Correcciones | 5 | FB-012: solapas de Flota, tractores y acoplados juntos, documentación en la ficha, Choferes aparte; pruebas y navegador |
| 2026-09-26 | 12:31 | 12:32 | 0 h 01 m | Interactivo | Despliegue/config. | 5 | Publicación v0.5.3 |
| 2026-09-26 | 12:37 | 12:38 | 0 h 01 m | Autónomo | Pruebas automáticas | 5 | Control del CI de v0.5.1–v0.5.3 (todo verde) |
| 2026-09-26 | 13:04 | 13:08 | 0 h 04 m | Interactivo | Correcciones | 5 | FB-013: patentes en Equipos y en el buscador/listado/ficha de viajes; pruebas (105) |
| 2026-09-26 | 13:08 | 13:09 | 0 h 01 m | Interactivo | Despliegue/config. | 5 | Publicación v0.5.4 |
| 2026-09-26 | 13:15 | 13:16 | 0 h 01 m | Autónomo | Pruebas automáticas | 5 | Control del CI de v0.5.4 (verde) |
| 2026-09-26 | 13:19 | 13:21 | 0 h 02 m | Interactivo | Correcciones | 5 | FB-014: combustible, mantenimiento, cubiertas, vencimientos y gastos como ítems propios del menú; pruebas (105) y navegador |
| 2026-09-26 | 13:21 | 13:22 | 0 h 01 m | Interactivo | Despliegue/config. | 5 | Publicación v0.5.5 |
| 2026-09-26 | 13:22 | 13:36 | 0 h 14 m | Autónomo | Desarrollo | 6 | Retomada con el OK de la usuaria: órdenes de compra (estados, aprobación, PDF), recepción parcial, cubiertas compradas individualizadas, transferencias, bajas, qué comprar, artículos y depósitos, dashboard, datos demo |
| 2026-09-26 | 13:36 | 13:42 | 0 h 06 m | Autónomo | Pruebas automáticas | 6 | 11 pruebas nuevas (116 en total), circuito completo en navegador y celular, build |
| 2026-09-26 | 13:42 | 13:45 | 0 h 03 m | Autónomo | Despliegue/config. | 6 | Documentación, versión 0.6.0, publicación |
| 2026-09-26 | 13:52 | 13:53 | 0 h 01 m | Autónomo | Pruebas automáticas | 6 | Control del CI de v0.5.5 y v0.6.0 (verde) |
| 2026-09-26 | 14:02 | 14:22 | 0 h 20 m | Autónomo | Desarrollo | 7 | Con el OK de la usuaria: facturación (también desde viajes), cobranzas y pagos con imputación parcial, facturas de proveedores, cuentas corrientes, caja y bancos, ARCA preparado, dashboard, datos demo |
| 2026-09-26 | 14:22 | 14:31 | 0 h 09 m | Autónomo | Pruebas automáticas | 7 | 8 pruebas nuevas (124 en total), recorrido completo en navegador y celular |
| 2026-09-26 | 14:31 | 14:34 | 0 h 03 m | Autónomo | Despliegue/config. | 7 | Documentación, versión 0.7.0, publicación |
| 2026-09-26 | 14:40 | 14:41 | 0 h 01 m | Autónomo | Pruebas automáticas | 7 | Control del CI de v0.7.0 (verde) |
| 2026-09-26 | 14:50 | 15:01 | 0 h 11 m | Autónomo | Desarrollo | 8 | Con el OK de la usuaria: motor de rentabilidad (camiones, viajes, choferes, clientes, circuitos, fleteros), estado de resultados sin duplicar, maquinaria en agro, centros de costo, gastos de estructura, pago de liquidaciones en caja |
| 2026-09-26 | 15:01 | 15:08 | 0 h 07 m | Autónomo | Pruebas automáticas | 8 | 6 pruebas nuevas + liquidación pagada (130 en total), recorrido en navegador y celular, demo más realista |
| 2026-09-26 | 15:08 | 15:11 | 0 h 03 m | Autónomo | Despliegue/config. | 8 | Documentación, versión 0.8.0, publicación |
| 2026-09-26 | 15:16 | 15:17 | 0 h 01 m | Autónomo | Pruebas automáticas | 8 | Control del CI de v0.8.0 (verde) |
| 2026-09-27 | 00:49 | 00:53 | 0 h 04 m | Interactivo | Correcciones | 8 | FB-015: construcción con reintentos y sin depender de Docker Hub si la base ya está en la PC |
| 2026-09-27 | 00:53 | 00:54 | 0 h 01 m | Interactivo | Despliegue/config. | 8 | Publicación v0.8.1 |
| 2026-09-27 | 01:15 | 01:30 | 0 h 15 m | Autónomo | Desarrollo | 9 | Con el OK de la usuaria: centro de alertas, dashboard ejecutivo con gráficos y variaciones, 18 reportes con filtros y descarga CSV/PDF |
| 2026-09-27 | 01:30 | 01:35 | 0 h 05 m | Autónomo | Pruebas automáticas | 9 | 10 pruebas nuevas (140 en total), los 18 reportes y descargas en navegador, celular, build |
| 2026-09-27 | 01:35 | 01:38 | 0 h 03 m | Autónomo | Despliegue/config. | 9 | Documentación, versión 0.9.0, publicación |
| 2026-09-27 | 01:43 | 01:44 | 0 h 01 m | Autónomo | Pruebas automáticas | 9 | Control del CI de v0.9.0 (verde) |
| 2026-09-27 | 02:52 | 03:05 | 0 h 13 m | Autónomo | Desarrollo | 10 | Con el OK de la usuaria: backups automáticos diarios con copia externa y pantalla de estado, Mi cuenta, límite de intentos por conexión, encabezados de seguridad, auditoría con filtros y CSV, índices, cargando/errores, ajustes para celular |
| 2026-09-27 | 03:05 | 03:12 | 0 h 07 m | Autónomo | Pruebas automáticas | 10 | 11 pruebas nuevas (151 en total), backup y restauración reales, 5 años de datos simulados, 48 pantallas en escritorio y celular |
| 2026-09-27 | 03:12 | 03:14 | 0 h 02 m | Autónomo | Despliegue/config. | 10 | Documentación, CI con backup y restauración, versión 0.10.0, publicación |
| 2026-09-27 | 13:29 | 13:35 | 0 h 06 m | Interactivo | Desarrollo | 10 | FB-016: viajes de ejemplo con los datos cargados para ver comisiones, con botón para borrarlos; 3 pruebas nuevas (154), navegador |
| 2026-09-27 | 13:35 | 13:36 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.10.1 |
| 2026-09-27 | 13:43 | 13:44 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.10.1 (verde) |
| 2026-09-27 | 13:44 | 13:56 | 0 h 12 m | Interactivo | Desarrollo | 10 | FB-017: importación masiva de campos y lotes con datos incompletos, ganado por lote, ingenieros agrónomos por campo y su comisión tras la cosecha; 6 pruebas nuevas (160), navegador con la planilla real |
| 2026-09-27 | 13:56 | 13:57 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.11.0 |
| 2026-09-27 | 13:57 | 13:59 | 0 h 02 m | Interactivo | Desarrollo | 10 | FB-018/FB-019: análisis y propuesta (orden de la ficha, uso del lote por período) |
| 2026-09-27 | 14:03 | 14:04 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.11.0 (verde) |
| 2026-09-27 | 14:06 | 14:15 | 0 h 09 m | Interactivo | Desarrollo | 10 | FB-018 ficha del campo reordenada; FB-019 ganado y cultivos por período con control de ocupación por fecha, cosecha terminada, alertas; 6 pruebas nuevas (166), navegador |
| 2026-09-27 | 14:15 | 14:17 | 0 h 02 m | Interactivo | Despliegue/config. | 10 | Publicación v0.12.0 |
| 2026-09-27 | 14:23 | 14:24 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.12.0 (verde) |
| 2026-09-27 | 14:31 | 14:37 | 0 h 06 m | Interactivo | Correcciones | 10 | FB-020: exportar campos y lotes en el formato de la importación para completarlos y reimportarlos sin duplicar; 2 pruebas nuevas (168), navegador con exportar → completar → importar |
| 2026-09-27 | 14:37 | 14:38 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.12.1 |
| 2026-09-27 | 14:44 | 14:45 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.12.1 (verde) |
| 2026-09-27 | 15:43 | 15:47 | 0 h 04 m | Interactivo | Correcciones | 10 | FB-021: propio/arrendado, propietario y vencimiento en exportar/importar campos; pruebas (168) y navegador |
| 2026-09-27 | 15:47 | 15:48 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.12.2 |
| 2026-09-27 | 15:54 | 15:55 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.12.2 (verde) |
| 2026-09-27 | 16:02 | 18:15 | 2 h 13 m | Usuaria | Carga de datos | 10 | Adaptó su planilla de campos y lotes y la importó |
| 2026-09-27 | 18:15 | 18:22 | 0 h 07 m | Interactivo | Desarrollo | 10 | FB-022: reportes de ocupación de campos y por lote (% sembrado, ganado, disponible, ingeniero), filtros fecha/ingeniero, recálculo de superficie al importar; pruebas (169) y navegador |
| 2026-09-27 | 18:22 | 18:23 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.13.0 |
| 2026-09-27 | 18:29 | 18:30 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.13.0 (verde) |
| 2026-09-27 | 18:25 | 18:37 | 0 h 12 m | Interactivo | Desarrollo | 10 | FB-023: planilla de carga en Excel (una hoja por dato, desplegables, campos y lotes completados, fichas incompletas) e importación por hoja; 3 pruebas nuevas (172), validación del archivo y navegador |
| 2026-09-27 | 18:37 | 18:39 | 0 h 02 m | Interactivo | Despliegue/config. | 10 | Publicación v0.14.0 |
| 2026-09-27 | 18:45 | 18:46 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.14.0 (verde) |
| 2026-09-27 | 21:32 | 21:46 | 0 h 14 m | Interactivo | Desarrollo | 10 | FB-024: planilla de carga con todo lo ya cargado (faltantes en amarillo, columna «Le falta»); importar reconoce lo cargado y solo completa lo vacío; pruebas (173), todas las hojas reimportadas sin cambios, navegador |
| 2026-09-27 | 21:46 | 21:47 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.15.0 |
| 2026-09-27 | 21:53 | 21:54 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.15.0 (verde) |
| 2026-09-27 | 22:12 | 22:15 | 0 h 03 m | Interactivo | Desarrollo | 10 | Revisión y prueba del skill UI UX Pro Max (aparte, sin instalarlo) y propuesta de carta de porte |
| 2026-09-27 | 22:16 | 22:24 | 0 h 08 m | Interactivo | Desarrollo | 10 | FB-025 revisión visual, letra más grande, logo del menú rehecho, menú plegable; FB-026 campo CTG / remito (migración aditiva); FB-027 viajes de ejemplo sin equipos armados y con CTG; pruebas (174), 49 pantallas en escritorio y celular |
| 2026-09-27 | 22:24 | 22:25 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.16.0 |
| 2026-09-27 | 22:32 | 22:33 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.16.0 (verde) |
| 2026-09-27 | 22:40 | 22:50 | 0 h 10 m | Interactivo | Correcciones | 10 | FB-028 actualizar montos de la liquidación y neto / con IVA; FB-029 comisión solo por % del chofer (sin reglas); pruebas (175) y navegador |
| 2026-09-27 | 22:50 | 22:51 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.17.0 |
| 2026-09-27 | 22:51 | 22:53 | 0 h 02 m | Interactivo | Desarrollo | 10 | FB-030: propuesta de cuenta corriente de choferes y talonarios |
| 2026-09-27 | 22:58 | 22:59 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.17.0 (verde) |
| 2026-09-27 | 23:02 | 23:08 | 0 h 06 m | Interactivo | Desarrollo | 10 | FB-031 estado automático del viaje, sin resumen económico ni «Avanzar»; FB-032 tablero de transporte; pruebas (175) y navegador |
| 2026-09-27 | 23:08 | 23:09 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.18.0 |
| 2026-09-27 | 23:17 | 23:18 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.18.0 (verde) |
| 2026-09-27 | 23:18 | 23:25 | 0 h 07 m | Interactivo | Correcciones | 10 | FB-033 tarifa del chofer como monto y % de comisión aplicado en la liquidación (migración aditiva, viajes de ejemplo, liquidación, exportación); pruebas actualizadas (175) y navegador |
| 2026-09-27 | 23:25 | 23:26 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.19.0 |
| 2026-09-27 | 23:26 | 23:39 | 0 h 13 m | Interactivo | Desarrollo | 10 | FB-030 cuenta corriente de choferes, ajustes, órdenes de pago con PDF, adelantos fuera de la liquidación y talonarios de todos los comprobantes internos (migración aditiva); 3 pruebas nuevas (178) y circuito completo en navegador |
| 2026-09-27 | 23:39 | 23:40 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.20.0 |
| 2026-09-27 | 23:48 | 23:49 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.19.0 y v0.20.0 (verdes) |
| 2026-09-27 | 23:49 | 23:58 | 0 h 09 m | Interactivo | Desarrollo | 10 | FB-035: medición de la construcción con Docker y cachés de compilación/paquetes, construcción de respaldo sin cachés |
| 2026-09-27 | 23:58 | 00:05 | 0 h 07 m | Interactivo | Correcciones | 10 | FB-034: liquidaciones revisadas en la cuenta corriente; liquidación, adelanto y pago en la misma pantalla; pruebas (179) y navegador |
| 2026-09-28 | 00:05 | 00:06 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.21.0 |
| 2026-09-28 | 00:13 | 00:14 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.21.0 (verde, incluida la construcción Docker con cachés) |
| 2026-09-28 | 00:10 | 00:15 | 0 h 05 m | Interactivo | Desarrollo | 10 | FB-036 retorno previsto en el viaje y tablero; FB-037 barra de guardar fija; FB-038 facturación por fecha de factura; prueba nueva (180) y navegador |
| 2026-09-28 | 00:15 | 00:16 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.22.0 |
| 2026-09-28 | 00:23 | 00:24 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.22.0 (verde) |
| 2026-09-28 | 00:47 | 00:52 | 0 h 05 m | Interactivo | Desarrollo | 10 | FB-039: guardar el viaje vuelve a la lista; retorno con el mismo equipo, cada viaje se finaliza con su descarga; prueba nueva (181) |
| 2026-09-28 | 00:55 | 01:06 | 0 h 11 m | Interactivo | Desarrollo | 10 | FB-040 revisar/aprobar liquidaciones por permiso; FB-041 retorno pendiente hasta toneladas de origen; FB-042 cuenta corriente en lista + panel; pruebas (183), construcción y navegador |
| 2026-09-28 | 01:06 | 01:07 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.23.0 |
| 2026-09-28 | 01:14 | 01:15 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.23.0 (verde) |
| 2026-09-28 | 01:24 | 02:01 | 0 h 37 m | Interactivo | Desarrollo | 10 | FB-043 hectáreas del campo repetidas en la importación + «Corregir superficies»; FB-044 reportes ordenables con títulos fijos; FB-045 guía de labores; FB-046 columnas y vistas en todas las pantallas (migración aditiva); FB-047 retorno automático / anulado; FB-048 tope de tarifa del chofer; FB-049 detalle de viajes en la factura; FB-050 contraer todo; FB-051 menú de choferes; pruebas (193) y navegador |
| 2026-09-28 | 02:07 | 02:12 | 0 h 05 m | Interactivo | Desarrollo | 10 | FB-052/FB-053: análisis y migración aditiva (lote del viaje, cliente propia empresa) — la sesión se cortó |
| 2026-09-28 | 16:36 | 16:46 | 0 h 10 m | Interactivo | Desarrollo | 10 | FB-052 campo · lote y cosecha activa; FB-053 viajes de Campo Fértil SRL sin facturar (movimiento interno); FB-054 sin indicadores en la cuenta corriente; pruebas (195) y navegador |
| 2026-09-28 | 17:13 | 17:14 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | Publicación v0.24.0 |
| 2026-09-28 | 17:20 | 17:21 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | Control del CI de v0.24.0 (verde) |
| 2026-09-29 | 01:20 | 01:45 | 0 h 25 m | Interactivo | Despliegue/config. | 10 | FB-055 cambio de estrategia: análisis del proyecto, Netlify (`netlify.toml`, build con migraciones seguras, reglas de ahorro de créditos), Neon, usuarios demo por rol y «Regenerar», backups/restore portables y lanzadores 10/11, etiqueta LOCAL, documentación; FB-056 corrección de la carga demo |
| 2026-09-29 | 01:45 | 01:52 | 0 h 07 m | Autónomo | Pruebas automáticas | 10 | Construcción real con la herramienta oficial de Netlify contra una base vacía (migraciones + demo + compilación + funciones), pruebas (197) y build |
| 2026-09-29 | 01:52 | 01:54 | 0 h 02 m | Interactivo | Despliegue/config. | 10 | Rama `pruebas-online`, PR y publicación v0.25.0 |
| 2026-09-29 | 01:58 | 01:59 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | CI del PR #1 verde (push y PR) y merge a main |
| 2026-09-29 | 02:01 | 02:09 | 0 h 08 m | Interactivo | Correcciones | 10 | FB-057: primera publicación en Netlify fallida (análisis del registro, conexión a la base en el primer uso, compilación sin base verificada, pruebas 197) |
| 2026-09-29 | 02:09 | 02:10 | 0 h 01 m | Interactivo | Despliegue/config. | 10 | PR y publicación v0.25.1 |
| 2026-09-29 | 02:15 | 02:16 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | CI del PR #2 verde y merge de v0.25.1 a main |
| 2026-09-29 | 21:45 | 21:53 | 0 h 08 m | Interactivo | Despliegue/config. | 10 | Guía para cargar variables en Netlify (Neon), primera publicación online correcta y registro del deploy |
| 2026-09-29 | 21:53 | 22:13 | 0 h 20 m | Interactivo | Correcciones | 10 | FB-058: etiqueta «Desarrollo» online y Dashboard caído (diagnóstico con latencia simulada, variables fijadas al compilar, cálculos en paralelo) |
| 2026-09-29 | 22:13 | 22:15 | 0 h 02 m | Interactivo | Despliegue/config. | 10 | PR #3 (v0.25.2), guía de acceso de visitantes y base Neon en Ohio |
| 2026-09-30 | 19:28 | 19:33 | 0 h 05 m | Interactivo | Despliegue/config. | 10 | FB-059: plan para llevar los datos reales online (restauración probada como usuario sin superusuario), docs |
| 2026-10-01 | 00:52 | 01:00 | 0 h 08 m | Interactivo | Correcciones | 10 | FB-059: backup/restauración online según versión de PostgreSQL de la base y error visible |
| 2026-10-01 | 01:05 | 01:06 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | CI del PR #3 verde y merge de v0.25.2 |
| 2026-10-01 | 01:54 | 01:57 | 0 h 03 m | Interactivo | Despliegue/config. | 10 | Datos reales cargados online: cierre de FB-059 y registros |
| 2026-10-04 | 17:05 | 17:47 | 0 h 42 m | Interactivo | Desarrollo | 10 | FB-060: limpieza de las pruebas online dejando solo choferes, unidades y campos (análisis de relaciones, SQL todo o nada, ERP.bat → 12, pruebas en copias) |
| 2026-10-04 | 17:50 | 17:55 | 0 h 05 m | Interactivo | Correcciones | 10 | FB-060: limpieza falló en PostgreSQL 18 (restrict_violation); reproducido con PostgreSQL 18 y corregido |
| 2026-10-04 | 18:05 | 18:36 | 0 h 31 m | Interactivo | Desarrollo | 10 | FB-061: importación de viajes ya realizados (planilla, vista previa, unidad del chofer, sin duplicar), verificación de liquidaciones y adelantos con fechas pasadas, pruebas |
| 2026-10-04 | 18:40 | 18:53 | 0 h 13 m | Interactivo | Desarrollo | 10 | Planilla modelo para importar viajes (probada con la importación) |
| 2026-10-04 | 18:53 | 19:01 | 0 h 08 m | Interactivo | Desarrollo | 10 | FB-062: N° de remito / carta de porte repetido solo con el mismo cliente, prueba y planilla actualizada |
| 2026-10-04 | 19:01 | 19:10 | 0 h 09 m | Interactivo | Desarrollo | 10 | FB-063: logo oficial desde el vector (versiones verde/blanca, isotipo, íconos) y ajuste en los PDF |
| 2026-10-04 | 23:24 | 23:37 | 0 h 13 m | Interactivo | Correcciones | 10 | FB-064: PDF de liquidación (logo, sin N° de viaje, monto neto, columnas para importes grandes) |
| 2026-10-04 | 23:37 | 23:44 | 0 h 07 m | Interactivo | Correcciones | 10 | FB-064/065: liquidación solo con origen y destino; sin adelantos/adicionales/descuentos (van a la cuenta corriente y la orden de pago) |
| 2026-10-04 | 23:58 | 00:22 | 0 h 24 m | Interactivo | Desarrollo | 10 | FB-066: paleta de la marca desde el logo oficial (formularios, botones, menú, gráficos validados, PDF), capturas de verificación |
| 2026-10-05 | 00:26 | 00:27 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | CI del PR #10 verde, merge de v0.27.0 y publicación online |
| 2026-10-05 | 00:37 | 00:49 | 0 h 12 m | Interactivo | Desarrollo | 10 | FB-067 importes con formato al tipear (componente, ≈25 campos, pruebas y prueba en navegador) y FB-068 menú lateral contraíble |
| 2026-10-05 | 00:49 | 00:52 | 0 h 03 m | Interactivo | Correcciones | 10 | FB-069: sin «Otro» en el medio de pago de los adelantos |
| 2026-10-05 | 00:53 | 01:09 | 0 h 16 m | Interactivo | Desarrollo | 10 | FB-069 sin medio de pago en adelantos y FB-070 tablero de siembra (cálculo, pantalla, celular, pruebas) |
| 2026-10-05 | 01:09 | 01:16 | 0 h 07 m | Interactivo | Correcciones | 10 | FB-071: detalle de la cuenta corriente solo con el concepto; columna Tipo en el PDF |
| 2026-10-05 | 01:16 | 01:50 | 0 h 34 m | Interactivo | Correcciones | 10 | FB-072 orden de pago (fecha de comprobantes, sin concepto, descripción del pago) y FB-073 logo en caché; preparación de la publicación online |
| 2026-10-05 | 01:51 | 01:52 | 0 h 01 m | Autónomo | Pruebas automáticas | 10 | CI del PR #11 verde, merge de v0.28.0 y publicación online |
| 2026-10-07 | 17:18 | 17:43 | 0 h 25 m | Interactivo | Desarrollo | 10 | FB-074: importación de adelantos (análisis, pantalla, pruebas, planilla modelo) y respuesta sobre reimportar campos |
| 2026-10-07 | 17:44 | 18:01 | 0 h 17 m | Interactivo | Desarrollo | 10 | FB-075: borrar campos para volver a importarlos (SQL todo o nada, ERP.bat → 13 local u online, pruebas en PostgreSQL 16 y 18) |
| 2026-10-09 | 00:19 | 00:27 | 0 h 08 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.29.0 (merge PR #12 tras el backup online de la usuaria) y PR #13 con la opción 13 |
| 2026-10-09 a 10-11 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | FB-076 a FB-080: análisis y anotación de pedidos; diseño de campos/arrendamiento y planillas modelo (varias rondas cortas; duración aproximada) |
| 2026-10-11 | 12:45 | 13:25 | 0 h 40 m | Interactivo | Desarrollo | 10 | FB-080: modelo y migración aditiva, cotizaciones, costo por campaña con reparto automático, importaciones de campos y lotes, pagos, pantallas, pruebas y revisión en navegador |
| 2026-10-11 | 13:27 | 14:05 | 0 h 38 m | Interactivo | Desarrollo | 10 | FB-080 ganadería aparte en costos de campos; FB-081 estado de resultados de camiones mes a mes (cálculo, importación de gastos con factura, amortizaciones, pantalla, pruebas) y publicación de v0.31.0 |
| 2026-10-11 | 14:05 | 14:08 | 0 h 03 m | Autónomo | Despliegue/config. | 10 | CI del PR #15 verde, merge y publicación online de v0.30.0 + v0.31.0 |
| 2026-10-11 | 18:58 | 19:12 | 0 h 14 m | Interactivo | Correcciones | 10 | FB-082: Finanzas deshabilitado para todos y tablero de transporte sin facturación (cambio, pruebas, PR) |
| 2026-10-11 | 19:15 | 19:30 | 0 h 15 m | Interactivo | Correcciones | 10 | FB-083: ERP → 13 con pagos del arrendamiento (corrección, prueba en copia, PR) |
| 2026-10-11 | 19:30 | 19:50 | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-084: estructura del estado de resultados agrícola (análisis y definiciones con la usuaria; duración aproximada) |
| 2026-10-17 | 22:35 | 23:10 | 0 h 35 m | Interactivo | Desarrollo | 10 | FB-085: neto por viaje e ingreso del lote por viajes (programado y probado; en pausa a pedido de la usuaria, no publicado) |
| 2026-10-17 | 23:15 | 23:55 | 0 h 40 m | Interactivo | Desarrollo | 10 | FB-076 a FB-079: tarifas editables en viajes cerrados, secciones por usuario, Ganadería con menú/permiso propios, acceso al tablero de siembra; pruebas y PR |
| 2026-10-18 | 02:05 | 02:30 | 0 h 25 m | Interactivo | Desarrollo | 10 | FB-086/087: filtro por fechas al pagar choferes y monto pagado (lo pagado de más queda como adelanto para el próximo pago); pruebas y revisión en navegador |
| 2026-10-22 | 23:30 | 23:35 | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.33.0 (merge PR #19 tras el backup online de la usuaria) |
| 2026-10-22 | 23:15 | 00:10 | 0 h 45 m | Interactivo | Desarrollo | 10 | FB-088: km por camión y mes solo para Administración (tabla y migración aditiva, permiso, carga a mano, importación con planilla, uso en el resultado de camiones, pruebas y revisión en navegador) |
| 2026-10-23 | — | — | 0 h 03 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.34.0 (merge PR #20 tras el backup online de la usuaria) |
| 2026-10-23 | 01:15 | 01:35 | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-089: importación de km desde el informe diario del GPS (suma por camión y mes, días repetidos), prueba con la planilla real de la usuaria |
| 2026-10-23 | 01:40 | 01:50 | 0 h 10 m | Interactivo | Correcciones | 10 | FB-089: filas repetidas distintas se suman (idénticas se cuentan una vez); suma exacta; control de totales contra la planilla real |
| 2026-10-23 | 01:50 | 02:30 | 0 h 40 m | Interactivo | Desarrollo | 10 | FB-090: importación masiva de combustible solo para Administración y pantalla única «Importar km y combustible» (permiso, planilla, pruebas, revisión en navegador) |
| 2026-10-23 | — | — | 0 h 03 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.35.0 (merge PR #21 tras el backup online de la usuaria) |
| 2026-10-23 | — | — | 0 h 10 m | Interactivo | Despliegue/config. | 10 | FB-091: v0.35.0 no aparecía online (el commit [sin-online] posterior tapaba la versión); corrección del script de Netlify y nueva publicación |
| 2026-10-23 | — | — | 0 h 05 m | Interactivo | Correcciones | 10 | FB-092: «Km por mes» fuera del menú (PR #22, no publicado a pedido de la usuaria) |
| 2026-10-23 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-092 grilla de km como primera solapa; FB-093 litros opcionales al importar combustible (PR #22, no publicado) |
| 2026-10-23 | — | — | 0 h 15 m | Interactivo | Correcciones | 10 | FB-094: decimales de Excel leídos como miles (litros 285,125) (PR #22, no publicado) |
| 2026-10-23 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | FB-095: consumo por equipo (km/l, l/100 km, $ por km) con los km por mes cuando no hay odómetro; pruebas |
| 2026-10-23 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-096: filtros por dominio y fechas en Consumo por equipo, dominio en vez de código; pruebas y revisión en navegador |
| 2026-10-23 | 02:47 | 02:52 | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.36.0 (merge PR #23 tras el backup online de la usuaria; confirmada online por la usuaria) |
| 2026-10-23 | 19:11 | 19:31 | 0 h 20 m | Interactivo | Desarrollo | 10 | PR #22 descartado; FB-085 retomado sobre v0.36.0; FB-084 estado de resultados agrícola por campo (gastos de campaña, precio por ha, pantallas, pruebas) |
| 2026-10-23 a 10-24 | — | 00:05 | 0 h 45 m | Interactivo | Desarrollo | 10 | FB-097 reimportar viajes completa datos faltantes; FB-098 desglose de liquidación de choferes en el resultado de camiones; pruebas y revisión en navegador (duración aproximada: hubo pausas entre mensajes) |
| 2026-10-24 | — | — | 0 h 05 m | Interactivo | Correcciones | 10 | FB-098: el desglose muestra solo el importe de cada chofer |
| 2026-10-24 | 13:25 | 13:30 | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.37.0 (merge PR #24 tras el backup online de la usuaria) y planilla modelo de viajes |
| 2026-10-24 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | FB-099: km cargados de los viajes y % de km cargados en el resultado de camiones; pruebas |
| 2026-10-24 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | FB-100: km del viaje en el formulario y distancias por recorrido (tabla, aprendizaje, propuesta, pantalla, migración con relleno, pruebas) |
| 2026-10-24 | 18:55 | 19:00 | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.38.0 (merge PR #25 tras el backup online de la usuaria) |
| 2026-10-26 | 12:25 | 14:00 | 1 h 35 m | Usuaria | Carga de datos | 10 | Carga de información (terminó a las 11:00 hora de Argentina = 14:00 UTC) |
| 2026-10-27 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-101: suma de renglones con Ctrl + clic en la cuenta corriente del chofer; revisión en navegador |
| 2026-10-27 | — | — | 0 h 15 m | Interactivo | Despliegue/config. | 10 | Entorno de desarrollo reiniciado: volver a clonar, instalar dependencias, base de pruebas y demo |
| 2026-10-27 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | FB-102: clasificación de ajustes del chofer (liquidación / gastos de viaje) y su efecto en el resultado de camiones; pruebas |
| 2026-10-27 | — | — | 0 h 20 m | Interactivo | Correcciones | 10 | FB-104: anular adelantos desde la cuenta corriente del chofer, con motivo; pruebas y revisión en navegador |
| 2026-10-27 | — | — | 0 h 10 m | Interactivo | Correcciones | 10 | FB-105: importar adelantos dentro de la pantalla de Adelantos |
| 2026-10-27 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | FB-106: filtro por fechas en Adelantos con totales del período; revisión en navegador |
| 2026-10-27 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | FB-107: pago parcial a choferes, lo pendiente queda como ajuste a favor; pruebas y revisión en navegador |
| 2026-10-27 | — | — | 0 h 10 m | Interactivo | Correcciones | 10 | Error al borrar campos (ERP.bat 13): PC con la versión vieja del script; reproducido y explicado |
| 2026-10-27 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.39.0 (merge PR #26 tras el backup online de la usuaria) |
| 2026-10-28 | — | — | 0 h 25 m | Interactivo | Despliegue/config. | 10 | Consulta de hosting para 10 usuarios: Workspace/Google Cloud, planes pagos de Netlify/Neon, VPS; se elige Hostinger KVM 2 |
| 2026-10-29 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Ayuda con el pago de Hostinger (no se pudo completar; queda pendiente FB-108) |
| 2026-10-29 | — | — | 0 h 55 m | Interactivo | Desarrollo | 10 | FB-109/110: km CTG/RTO y km reales en el viaje e importación; se quita la mercadería propia de todo el sistema; pruebas y revisión en navegador |
| 2026-10-29 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | FB-111: pago a choferes con varios medios (tabla nueva con relleno, formulario, tesorería, detalle y PDF); pruebas y revisión en navegador |
| 2026-10-29 | — | — | 0 h 35 m | Interactivo | Correcciones | 10 | FB-112: cuenta corriente del chofer sin listas de adelantos/ajustes (detalle por renglón), suma flotante y colores; revisión en navegador |
| 2026-10-29 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | FB-113: filtros por chofer y situación en Adelantos; revisión en navegador |
| 2026-10-29 | — | — | 0 h 30 m | Interactivo | Correcciones | 10 | FB-114: clasificación de ajustes que «no toma el cambio»: reproducción en v0.39.0 y v0.40.0, guardado automático al elegir. Consulta: viajes de Campo Fértil en la facturación de camiones |
| 2026-10-29 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | FB-115: clasificar ajustes en el renglón de la cuenta corriente y todos juntos (se descartó una pantalla aparte a pedido); pruebas y revisión en navegador |
| 2026-10-29 | — | — | 0 h 20 m | Interactivo | Correcciones | 10 | FB-116: pie fijo y compacto en el pago a choferes; revisión en navegador |
| 2026-10-29 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.40.0 (merge PR #27 tras el backup online de la usuaria) |
| 2026-10-29 | — | — | 0 h 15 m | Interactivo | Correcciones | 10 | FB-117: suma flotante al centro y ancho del «Va a»; revisión en navegador |
| 2026-10-29 | — | — | 0 h 15 m | Interactivo | Correcciones | 10 | FB-118: cuenta corriente del chofer con scroll propio y encabezado fijo; revisión en navegador |
| 2026-10-29 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | FB-119/120: botón y pantalla Ajustes (clasificar), se saca el «Va a» de la cuenta corriente, filtros por fechas/chofer/estado en Liquidaciones, Ajustes y Órdenes de pago; revisión en navegador |
| 2026-10-29 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | FB-121: eliminar viajes (ficha y selección múltiple), reglas de seguridad, auditoría; pruebas y revisión en navegador |
| 2026-10-29 | — | — | 0 h 25 m | Interactivo | Correcciones | 10 | FB-121: de eliminar a anular viajes (también finalizados), pruebas y revisión en navegador |
| 2026-10-29 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | FB-122: alta rápida de fletero desde el viaje; revisión en navegador |
| 2026-10-29 | — | — | 0 h 15 m | Interactivo | Correcciones | 10 | FB-121: prueba de CI fallida al anular ida + retorno (el camión quedaba «En viaje» según el orden); se liberan los equipos al final; consulta de Hostinger (funciones adicionales) |
| 2026-10-30 | — | — | 1 h 30 m | Interactivo | Despliegue/config. | 10 | FB-108: compra del VPS (destrabe de Hostinger), scripts de instalación / datos desde Neon / actualización, guía paso a paso en la consola web (deploy key, marcas de pegado, PostgreSQL 18 de Neon), instalación y restauración verificadas, backup manual |
| 2026-10-30 | — | — | 0 h 10 m | Interactivo | Correcciones | 10 | FB-123: solo la versión abajo del menú |
| 2026-10-30 | — | — | 0 h 40 m | Interactivo | Despliegue/config. | 10 | FB-108/124: dominio erp.campofertilsrl.com (registro A en Enom, HTTPS), mudanza final de datos y redirección de Netlify al servidor nuevo |
| 2026-10-30 | — | — | 0 h 15 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.41.1 (merge PR #29), actualización del VPS y guía para cambiar la contraseña de Neon |
| 2026-10-30 | — | — | 0 h 35 m | Interactivo | Despliegue/config. | 10 | FB-125: ERP.bat → 10 baja a la PC el backup del servidor (SSH con llave propia, verificación, retención) |
| 2026-11-02 | — | — | 0 h 50 m | Interactivo | Despliegue/config. | 10 | FB-126: backup diario del servidor a Google Drive (rclone, OAuth por túnel SSH, cron, verificación); consultas (abrir el ERP y la conversación en otra PC, backups del viernes) |
| 2026-11-02 | — | — | 0 h 45 m | Interactivo | Correcciones | 10 | FB-126: ajustes de la conexión con Google Drive (remoto a medias, sesión visible, permiso pedido en la PC, puerto ocupado); primera subida confirmada |
| 2026-11-02 | — | — | 0 h 10 m | Interactivo | Despliegue/config. | 10 | Repaso de pendientes (FB-103 resuelto; FB-084, FB-127 y FB-128 pendientes) |
| 2026-11-02 | — | — | 2 h 40 m | Interactivo | Desarrollo | 10 | v0.42.0: FB-129 a FB-135 (N° de chofer, tarifa llena o %, se afora, movimiento interno con RTO propio, rentabilidad de camiones con chofer, amortización por meses, sin botón Liquidación en el panel del chofer, FB-136 «Solo pendiente / Todo» en la cuenta corriente y su PDF, N° de chofer en rentabilidad, FB-137 publicación automática con backup); pruebas y revisión en el navegador |
| 2026-11-02 | — | — | 0 h 10 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.42.0 (merge PR #30) y actualización del VPS (confirmada por la usuaria); se sigue con el flujo manual de backup y publicación |
| 2026-11-02 | — | — | 0 h 45 m | Interactivo | Correcciones | 10 | v0.42.1: FB-133 en Reportes → Rentabilidad por camión (chofer y espacio), FB-138 km según el filtro (km por mes prorrateados), FB-139 sin cantidad de viajes en el desglose de choferes |
| 2026-11-02 | — | — | 0 h 25 m | Interactivo | Correcciones | 10 | Publicación de v0.42.1; v0.42.2: FB-140 camión «En viaje» sin viaje (reparación automática en el tablero), FB-141 ingresos de la rentabilidad por camión sin internos |
| 2026-11-03 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.42.2 (merge PR #32) y actualización del VPS (confirmada por la usuaria) |
| 2026-11-03 | — | — | 0 h 15 m | Interactivo | Correcciones | 10 | v0.42.3: FB-142 PDF de rentabilidad por camión más espaciado |
| 2026-11-03 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.43.0: FB-143 repartir gastos de flota entre vehículos y meses (pantalla nueva, pruebas, revisión en el navegador) |
| 2026-11-03 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.43.0: FB-144 toneladas de aforo (migración aditiva, cálculo en viaje/tarifas/liquidaciones, pruebas, navegador) |
| 2026-11-03 | — | — | 0 h 20 m | Interactivo | Correcciones | 10 | v0.43.0: FB-145 ficha de camiones y acoplados (orden y sin cambio manual de estado) |
| 2026-11-04 | — | — | 0 h 20 m | Interactivo | Correcciones | 10 | v0.43.0: FB-145 cambio manual solo a taller / fuera de servicio en tractores y acoplados |
| 2026-11-04 | — | — | 0 h 40 m | Interactivo | Correcciones | 10 | v0.43.0: FB-146 unidad (tractor + acoplado) en pantallas y reportes de camiones |
| 2026-11-04 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.43.0: FB-147 repartir gastos según el uso del mes (km del GPS o viajes) |
| 2026-11-04 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.43.0 (merge PR #33) |
| 2026-11-04 | — | — | 0 h 25 m | Interactivo | Correcciones | 10 | v0.43.1: FB-148 unidades en el nuevo gasto de flota |
| 2026-11-04 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.43.1: FB-149 gastos que se repiten cada mes desde una fecha |
| 2026-11-04 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.43.1 (merge PR #34) |
| 2026-11-04 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.44.0: FB-150 categorías de gastos de flota configurables y peajes desde Gastos (migración aditiva, cálculos, importación, pruebas, navegador) |
| 2026-11-04 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.44.0: FB-151 popup con la composición de cada renglón del resultado de camiones; FB-152 filtro de fechas en gastos de flota |
| 2026-11-04 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.44.0: FB-153 popup configurable (por cliente, camión, cliente y camión; mes a mes o período) |
| 2026-11-04 | — | — | 0 h 25 m | Interactivo | Correcciones | 10 | v0.44.0: FB-154 popup del mes y la línea donde se hace clic |
| 2026-11-04 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.44.0 (merge PR #35) |
| 2026-11-05 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.45.0: FB-155 service y cubiertas por km (migración aditiva, resultado y rentabilidad); FB-156 estado de resultados de camiones en PDF |
| 2026-11-05 | — | — | 0 h 30 m | Interactivo | Correcciones | 10 | FB-157: ERP.bat → 10 colgado en la conexión (diagnóstico guiado: servidor, red, llave; límite de tiempo en el script) |
| 2026-11-05 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.46.0: FB-158 popup por cliente y camión; FB-159 unificar clientes (migración aditiva, alias en importación, pruebas, navegador) |
| 2026-11-06 | — | — | 0 h 40 m | Interactivo | Análisis/diseño | 10 | FB-160 Planta: relevamiento de la planilla de ingresos (columnas, fórmulas de servicios, estados, fletes) y propuesta en dos partes |
| 2026-11-07 | — | — | 2 h 30 m | Interactivo | Desarrollo | 10 | v0.47.0: FB-160 Planta parte 1 (migración aditiva, ingresos, cálculos, servicios, precios, stock, silos, vínculo con viajes, pruebas, navegador) |
| 2026-11-07 | — | — | 0 h 40 m | Autónomo | Análisis/diseño | 10 | FB-161 Rentabilidad de flota: relevamiento de lo existente (viajes, flota, choferes, gastos, amortizaciones, resultado de camiones) y diseño sin duplicar datos |
| 2026-11-07 | — | — | 0 h 30 m | Autónomo | Despliegue/config. | 10 | FB-161: migración aditiva (depreciación en equipos, historial tractor + acoplado, gastos compartidos, ingresos de flota, cierres y ajustes, motivo de parada), permisos, parámetro y estados nuevos |
| 2026-11-07 | — | — | 4 h 10 m | Autónomo | Desarrollo | 10 | v0.48.0: FB-161 motor de rentabilidad (importes trazables por mes), agrupación por tractor/acoplado/conjunto/flota, vista por viaje, cierres y ajustes, gastos compartidos, pantallas y exportación Excel/PDF |
| 2026-11-07 | — | — | 0 h 45 m | Autónomo | Pruebas automáticas | 10 | FB-161: 12 pruebas con casos controlados (dos acoplados, retorno vacío y cargado, depreciación, gasto compartido, equipo sin viajes, baja, cierre) + suite completa (289) + navegador |
| 2026-11-07 | — | — | 0 h 20 m | Autónomo | Correcciones | 10 | FB-161: método de depreciación por defecto en fichas existentes, textos de indicadores y del reparto |
| 2026-11-07 | — | — | 0 h 15 m | Interactivo | Análisis/diseño | 10 | FB-162: análisis del pedido (campos y lotes por separado; lotes con nombres que no coinciden con el campo) |
| 2026-11-07 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.48.0: FB-162 importar lotes sin campaña eligiendo el campo, campos sin arrendamiento obligatorio, pasar lotes a otro campo, planilla de lotes |
| 2026-11-07 | — | — | 0 h 20 m | Interactivo | Pruebas automáticas | 10 | FB-162: 3 pruebas nuevas + suite completa (292) + navegador |
| 2026-11-07 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.48.0 (merge PR #38) |
| 2026-11-07 | — | — | 0 h 45 m | Interactivo | Pruebas automáticas | 10 | v0.48.1: revisión de seguridad de v0.48.0 (permisos con usuarios de prueba, datos alterados en la importación de lotes, fórmulas en Excel/CSV, librerías) |
| 2026-11-07 | — | — | 0 h 35 m | Interactivo | Despliegue/config. | 10 | v0.48.1: actualización de librerías con fallas de seguridad (versiones menores), pruebas completas, compilación y recorrida de pantallas |
| 2026-11-07 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.48.1 (merge PR #39) |
| 2026-11-07 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.49.0: FB-163 inhibidor de olor (migración aditiva) y precio del cliente al facturar en Servicios a productores; pruebas y navegador |
| 2026-11-07 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.49.0: FB-164 ingreso según productor (propio con campo / tercero) y viajes del mismo cereal; FB-165 servicios propios como gasto del campo en el estado agrícola; pruebas y navegador |
| 2026-11-07 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.50.0: FB-166 tipografía Inter centralizada, jerarquía, tablas, contraste y selector de tamaño de letra; revisión en navegador |
| 2026-11-07 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.51.0: FB-167 «Ingreso en planta» en el viaje (tilde, botón en la ficha, columna de importación, filtro y control en el ingreso a planta; migración aditiva; pruebas y navegador) |
| 2026-11-07 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.52.0: FB-168 CTG del viaje en el ingreso, puntos redondeados, dólar BNA propuesto editable; pruebas y navegador |
| 2026-11-10 | — | — | 0 h 10 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.49.0 a v0.52.0 (merge PR #40, #41, #42 y #43) |
| 2026-11-10 | — | — | 4 h 30 m | Interactivo | Desarrollo | 10 | v0.53.0: FB-169 a FB-174 (ancho, % sobre facturación, viajes, estado y prioridad de carga, planta dólar divisa e historial de precios, km sin viaje); pruebas y navegador |
| 2026-11-11 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.53.0 (merge PR #44) |
| 2026-11-11 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.54.0: FB-175 ventana de columnas; FB-176/177 dólar de planta (divisa BNA con histórico, BCRA de respaldo); navegador |
| 2026-11-12 | — | — | 4 h 00 m | Interactivo | Desarrollo | 10 | v0.55.0: FB-178 contratos de arrendamiento por campo (rehecho tras el ejemplo de la usuaria) y FB-179 razones sociales; migración, pruebas y navegador |
| 2026-11-12 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.54.0 y v0.55.0 (merge PR #45 y #46) |
| 2026-11-13 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.56.0: FB-180 aviso junto al campo, FB-181 formulario del campo sin propietario/contrato, FB-182 pantalla de lotes y cultivos con fechas editables; pruebas y navegador |
| 2026-11-13 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.56.0 (merge PR #47) |
| 2026-11-13 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.56.1: FB-185 orden de la ficha del campo; navegador |
| 2026-11-13 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.56.1 (merge PR #48) |
| 2026-11-13 | — | — | 2 h 30 m | Interactivo | Desarrollo | 10 | v0.57.0: FB-184 egresos de planta (silos, stock, destino, flete); migración, pruebas y navegador |
| 2026-11-13 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.57.0: FB-186 a FB-189 (imputa a, pendiente del chofer, fechas vacías del cultivo, merma por humedad); pruebas y navegador |
| 2026-11-13 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.57.0: FB-190 a FB-192 (viajes del día, índice novillo, sin dólar A 3500) |
| 2026-11-13 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.57.0 (merge PR #49) |
| 2026-11-14 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.57.1: FB-193 a FB-196 (mermas de ingresos cargados, cotizaciones en Configuración y traer en paralelo con motivo, stock en t) |
| 2026-11-14 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.57.1: FB-197 dólar divisa de días anteriores |
| 2026-11-14 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.57.1 (merge PR #50) |
| 2026-11-14 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.57.2: FB-198/199 dólar divisa por rango y buscador nuevo del BNA (diagnóstico con la usuaria) |
| 2026-11-14 | — | — | 0 h 05 m | Interactivo | Despliegue/config. | 10 | Publicación de v0.57.2 (merge PR #51) |
| 2026-11-14 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.57.3: FB-200 traer todas las cotizaciones con el rango |
| 2026-11-14 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.58.0: FB-201 cosechas desde ingresos a planta |
| 2026-11-14 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.58.0: FB-201 ajustes (cereal+campo+lote, sin alta manual) y FB-202 kg con merma editables |
| 2026-11-14 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.57.3 y v0.58.0 |
| 2026-11-14 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.58.1: FB-203 cosechas que no aparecían |
| 2026-11-16 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-204 fleteros aparte |
| 2026-11-16 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-205 viaje sin descarga del anterior |
| 2026-11-16 | — | — | 2 h 30 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-206 filtros a gusto por usuario y FB-207 unificar lugares |
| 2026-11-16 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-208 mermas por cereal |
| 2026-11-16 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.59.0: tabla de colza (archivo) y FB-209 recalcular mermas |
| 2026-11-16 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-210 cuenta corriente del chofer en Excel |
| 2026-11-16 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.59.0: FB-211 viajes pendientes de completar en el tablero |
| 2026-11-17 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.58.1 y v0.59.0 |
| 2026-11-17 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.59.1: FB-212 solo cereales en planta y FB-213 puntos hacia arriba |
| 2026-11-17 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.59.1: FB-214 humedad que se busca en la tabla |
| 2026-11-17 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.59.1 |
| 2026-11-17 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.59.2: FB-215 usar la merma propuesta |
| 2026-11-17 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.59.2 |
| 2026-11-17 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.59.3: FB-216 botón Recalcular |
| 2026-11-17 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.59.3 |
| 2026-11-18 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.59.4: FB-217 pendientes aparte y FB-218 Rto/CTG en liquidación |
| 2026-11-18 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.59.5: FB-219 contratos a % de cosecha |
| 2026-11-18 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.59.5: FB-220 campo propio solo uso y valor estimado |
| 2026-11-18 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.59.5: FB-221 campo ganadero sin agrónomo |
| 2026-11-18 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.59.6: FB-222 novillo por mes y FB-223 pizarra histórica |
| 2026-11-18 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.59.6: FB-224 novillo día a día y FB-225 mes en curso |
| 2026-11-18 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.59.7: FB-226 columnas en ingresos a planta |
| 2026-11-18 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.59.8: FB-227 CTG al cambiar de viaje |
| 2026-11-18 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.59.9: FB-228 viajes pendientes de ingresar |
| 2026-11-18 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.60.0: FB-229 sumar renglones con Ctrl + clic |
| 2026-11-18 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.60.1: FB-230 cerrar ingresos |
| 2026-11-18 | — | — | 0 h 10 m | Interactivo | Publicación | 10 | Publicación de v0.59.4 a v0.60.1 |
| 2026-11-20 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.60.2: FB-231 precio manual de cereales sin pizarra |
| 2026-11-20 | — | — | 5 h 30 m | Interactivo | Desarrollo | 10 | v0.61.0: FB-232 contratos de venta de cereal y valorización de la cosecha, FB-233 a FB-244 (total en ingresos, fechas de cultivos, silos con stock, CTG del viaje en el egreso, cotizaciones en el inicio, CI optimizado y verificación local, parte diario de hacienda con categorías, usuarios sin mail, informe por campo, rentabilidad de flota plegable con movimiento interno y gráficos, se quita Resultado de camiones) |
| 2026-11-20 | — | — | 0 h 10 m | Interactivo | Publicación | 10 | Publicación de v0.60.2 y v0.61.0 (merge PR #67 y #68) |
| 2026-11-22 | — | — | 3 h 40 m | Interactivo | Desarrollo | 10 | v0.61.1 a v0.62.0: FB-245 campos del encargado, FB-246 correcciones del parte, FB-247 stock de hacienda con control de conteos, FB-248 pantalla del encargado en dos pasos, FB-249 precio fijo en contratos, FB-250 entregas primero a lo fijado, FB-251 egreso con N° de contrato |
| 2026-11-22 | — | — | 0 h 15 m | Interactivo | Publicación | 10 | Publicación de v0.61.1 y v0.62.0 (merge PR #69 y #70, con combinación de conflictos y verificación) |
| 2026-11-22 | — | — | 1 h 50 m | Interactivo | Desarrollo | 10 | v0.62.1: FB-252 entregas por fijación, FB-253 PR al publicar, FB-254 Costos arriba en el menú, FB-255 indicadores de flota, FB-256 egreso con comprador, contratos pendientes y excedente |
| 2026-11-22 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.62.1 (merge PR #71) |
| 2026-11-23 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.62.2: FB-257 egresos tildar y sumar, FB-258 resumen de contratos con precio ponderado, FB-259 cancelar saldo de contrato |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.62.2 (merge PR #72) |
| 2026-11-23 | — | — | 0 h 10 m | Interactivo | Análisis | 10 | FB-262: análisis del pedido de Estado de resultados agrícola y las 4 decisiones contables consultadas |
| 2026-11-23 | 01:10 | 01:30 | 0 h 20 m | Autónomo | Desarrollo | 10 | FB-262: motor (A/B/C, fletes, gastos del comprador, criterios de reparto), agrupaciones, indicadores, pantallas, exportación |
| 2026-11-23 | 01:30 | 01:33 | 0 h 03 m | Autónomo | Configuración | 10 | FB-262: migración aditiva, permiso de cierre |
| 2026-11-23 | 01:33 | 01:44 | 0 h 11 m | Autónomo | Pruebas automáticas | 10 | FB-262: 14 casos + cierre; verificación completa (379 pruebas + build) y revisión en pantalla |
| 2026-11-23 | 01:40 | 01:42 | 0 h 02 m | Autónomo | Correcciones | 10 | FB-262: datos de prueba sin dólar para el arrendamiento, tarjetas que se cortaban |
| 2026-11-23 | 01:44 | 01:50 | 0 h 06 m | Autónomo | Desarrollo | 10 | FB-262: documentación del módulo |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.62.3 y v0.63.0 (merge PR #73) |
| 2026-11-23 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.63.1: FB-263 franja de cotizaciones por grupo (solo pizarras) e índice del novillo del mes cerrado; FB-264 labor por campo con lote opcional |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.63.1 (merge PR #74) |
| 2026-11-23 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.63.2: FB-265 pantalla de liquidaciones del comprador en el menú |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.63.2 (merge PR #75) |
| 2026-11-23 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.64.0: FB-266 labor: campos según las siembras de la campaña; FB-267 cultivo tomado de la campaña y labores sin cultivo en el estado de resultados |
| 2026-11-23 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.64.0: FB-268 insumos de la labor cargados a mano (sin stock) |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.64.0 (merge PR #76) |
| 2026-11-23 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.65.0: FB-269 labor: ha sembradas del cultivo en el campo |
| 2026-11-23 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.65.0: FB-270 labor por valor/ha en pesos o dólares con dólar divisa de la fecha de compra |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.65.0 (merge PR #77) |
| 2026-11-23 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.66.0: FB-271 insumos de la labor por valor/ha o total en pesos o dólares con fecha de compra |
| 2026-11-23 | — | — | 0 h 55 m | Interactivo | Desarrollo | 10 | v0.66.0: FB-272 labor con insumos de stock o manuales y servicio propio / de tercero; FB-273 pestaña de gastos globales y manuales |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.66.0 (merge PR #78) |
| 2026-11-23 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.67.0: FB-274 gasto agrícola en pesos o dólares; FB-275 ciclo, varios cultivos y razón social sugerida |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.67.0 (merge PR #79) |
| 2026-11-23 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.67.1: FB-276 rendimientos en pesos o dólares |
| 2026-11-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.67.1 (merge PR #80) |
| 2026-11-23 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.67.2: FB-277 consolidado por cereal |
| 2026-11-24 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.67.2 (merge PR #81) |
| 2026-11-24 | — | — | 0 h 20 m | Interactivo | Análisis | 10 | Explicación del cálculo del arrendamiento por lote |
| 2026-11-24 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.67.3: FB-278 indicadores en un cuadro aparte |
| 2026-11-24 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.67.4: FB-279 fletes de ingreso y egreso de planta en los costos directos |
| 2026-11-24 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.68.0: FB-280 ingreso desde la liquidación del comprador (o lo entregado a contratos) |
| 2026-11-24 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.68.0: FB-281 ingreso sobre t netas de planta y valorización parcial |
| 2026-11-24 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.68.0 (merge PR #82) |
| 2026-11-25 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.69.0: FB-282 caja de la oficina con egresos imputados a adelantos y gastos de equipo |
| 2026-11-25 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.69.0: FB-283 asociar a la caja adelantos ya cargados (solo administrador) |
| 2026-11-25 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.69.0: FB-284 cotizaciones del inicio también en dólares |
| 2026-11-25 | — | — | 2 h 30 m | Interactivo | Desarrollo | 10 | v0.70.0: FB-285 conexión con ARCA (certificado por razón social, consulta de CTG, «Traer de ARCA» en ingresos y egresos) |
| 2026-11-25 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.69.0 y v0.70.0 (merge PR #83 y #84) |
| 2026-11-25 | — | — | 0 h 25 m | Interactivo | Corrección | 10 | v0.70.1: FB-287 alta de cuenta de caja con saldo inicial vacío |
| 2026-11-25 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.71.0: FB-286 conectados ahora y aviso de actualización con cierre de sesiones |
| 2026-11-25 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.71.0: FB-288 «Gastos» en la caja (Peaje / Playa con CTG / Otro, como gasto del equipo) |
| 2026-11-26 | — | — | 2 h 10 m | Interactivo | Desarrollo | 10 | v0.72.0: FB-289 egresos pendientes de aplicar y aplicación manual a contratos (pase de lo existente) |
| 2026-11-26 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.72.0: FB-290 resumen por comprador y cereal |
| 2026-11-26 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.72.0: FB-291 valorización de lo entregado sin liquidar al promedio ponderado; orden de columnas del resumen |
| 2026-11-26 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.73.0: FB-292 encargado general (ENCARGADOCAMPO) con el parte de todos los campos |
| 2026-11-26 | — | — | 0 h 10 m | Interactivo | Publicación | 10 | Publicación de v0.70.1, v0.71.0, v0.72.0 y v0.73.0 (merge PR #85 a #88) |
| 2026-11-26 | — | — | 0 h 25 m | Interactivo | Corrección | 10 | v0.73.1: FB-293 el pase de los contratos no corría en el servidor (faltaba tsconfig.json en la imagen) |
| 2026-11-26 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.73.1 (merge PR #89) |
| 2026-11-26 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.73.2: FB-294 resultado operativo e indicadores destacados; PDF con el total y una hoja por camión |
| 2026-11-26 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.73.2 (merge PR #90) |
| 2026-11-27 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.74.0: FB-295 calendario (vencimientos y eventos) |
| 2026-11-27 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.74.0: FB-296 pagos con importe en el calendario (por pagar por día y por mes) |
| 2026-11-27 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.74.0: FB-297 eventos que se repiten y recordatorios por mail |
| 2026-11-27 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.74.0: FB-298 movimientos entre campos en el parte de hacienda |
| 2026-11-27 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.74.0 (merge PR #91) |
| 2026-11-27 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.75.0: FB-299 traslado de hacienda a un tercero |
| 2026-11-27 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.75.0: FB-300 movidos entre campos descuentan del stock y se indica el destino |
| 2026-11-28 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.75.0: FB-301 calendario con ventana de nuevo evento y panel de pendientes |
| 2026-11-28 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.75.0: FB-302 arrastrar eventos de un día a otro en el calendario |
| 2026-11-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.75.0 (merge PR #92) |
| 2026-11-30 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.76.0: FB-303 fletero a mano y FB-304 turnos / cupos con Excel |
| 2026-11-30 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.76.0: FB-305 turnos correlativos por día y por origen |
| 2026-12-01 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.76.0 (merge PR #93) |
| 2026-12-02 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-307 descargar todo para análisis (Excel con una hoja por tema) |
| 2026-12-02 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-308 importar insumos con código, precios y stock por depósito |
| 2026-12-03 | — | — | 1 h 40 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-309 orden de carga que crea el viaje a completar |
| 2026-12-03 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-310 filtros y rango de fechas en turnos; orden de carga sin kilos |
| 2026-12-03 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-311 importar el inventario por producto y depósito |
| 2026-12-03 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-312 CTG única y remito único por cliente |
| 2026-12-03 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-313 choferes y equipos de fleteros; CUIT/CUIL sin repetir |
| 2026-12-03 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-314 acopio de combustible |
| 2026-12-03 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.77.0: FB-315 aviso de actualización como notificación con sonido |
| 2026-12-03 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.77.0 (merge PR #94) |
| 2026-12-04 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-316 ingreso a la caja sin categoría |
| 2026-12-04 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-317 campos por cereal en la orden de carga |
| 2026-12-04 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-318 CTG y toneladas de descarga / aforo en la liquidación |
| 2026-12-04 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-319 cajas y bancos por usuario |
| 2026-12-04 | — | — | 2 h 00 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-320 stock de insumos por lote |
| 2026-12-04 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-321 movilidades en Flota |
| 2026-12-04 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-322 cisternas en el acopio de combustible |
| 2026-12-04 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.78.0: FB-323 editar viajes finalizados hasta la liquidación |
| 2026-12-04 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.78.0 (merge PR #95) |
| 2026-12-04 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-324 filtro por proveedor en combustible |
| 2026-12-04 | — | — | 0 h 55 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-325 importar el inventario con lotes |
| 2026-12-06 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-326 aviso de importar insumos en Importar artículos |
| 2026-12-06 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-327 cisternas en el menú y chofer → equipo en el acopio |
| 2026-12-06 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-327 cisternas dentro del control de acopio; FB-328 artículos en el insumo manual de la labor |
| 2026-12-07 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-329 viajes duplicados: aviso y filtro para administradores |
| 2026-12-07 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-330 viaje: solo «Editar» |
| 2026-12-07 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-331 filtros y lotes en Stock; FB-332 menú sin Artículos |
| 2026-12-07 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-333 stock solo con existencia; FB-334 entrega a un tercero |
| 2026-12-07 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.79.0: FB-335 borrar cargas de combustible importadas |
| 2026-12-07 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.79.0 (merge PR #96) |
| 2026-12-07 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.80.0: FB-336 borrar el stock de insumos para volver a importar |
| 2026-12-07 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.80.0: FB-337 responsables de movilidades en el acopio |
| 2026-12-07 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.80.0 (merge PR #97) |
| 2026-12-07 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.81.0: FB-338 consumo separado por equipos y movilidades |
| 2026-12-07 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.81.0: FB-339 borrar acopio vacío y tanque ↔ cisterna |
| 2026-12-07 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.81.0: FB-340 corregir movimientos del acopio |
| 2026-12-07 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.81.0: FB-341 km del GPS sin viaje en PDF |
| 2026-12-09 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.82.0: FB-342 labores repartidas en varios campos / lotes |
| 2026-12-09 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.82.0: FB-343 modificar labores |
| 2026-12-09 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.82.0: FB-344 orden de carga chofer ↔ fletero ↔ dominio |
| 2026-12-09 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.82.0: FB-345 viajes chofer ↔ fletero ↔ dominio |
| 2026-12-09 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.82.0: FB-346 ver la contraseña |
| 2026-12-09 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.82.0 (merge PR #98) |
| 2026-12-09 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.82.1: FB-347 listas desplegables de chofer y equipo del fletero |
| 2026-12-09 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.82.1: FB-349 equipo que maneja cada chofer del fletero |
| 2026-12-09 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.82.1 (merge PR #99) |
| 2026-12-10 | — | — | 7 h 00 m | Interactivo | Desarrollo | 10 | v0.83.0: FB-350 módulo de sueldos (recibos en PDF, convenios del Plus, cargas de choferes a camiones, probar en la PC local) |
| 2026-12-10 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.0 (merge PR #100) |
| 2026-12-10 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-351 PDF de km sin viaje, una hoja por camión |
| 2026-12-10 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-352 letra más chica |
| 2026-12-10 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-353 pendiente de liquidar en la cuenta del chofer |
| 2026-12-10 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-353 ajuste (solo viajes) y FB-354 campos con ganado |
| 2026-12-10 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-355 cosechas desde los egresos directos |
| 2026-12-10 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-356 movimientos de stock de varios productos |
| 2026-12-10 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-357 tipo de entrega a terceros |
| 2026-12-10 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-358 chofer, equipo y dominio se completan solo si están vacíos |
| 2026-12-10 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.83.1: FB-359 archivos de sueldos para Cresium (recibo y plus) |
| 2026-12-10 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.1 (merge PR #101) |
| 2026-12-10 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.83.2: FB-360 adelantos de sueldo masivos (mismo monto o % del recibo) |
| 2026-12-10 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.83.3: FB-361 Plus base y CBU de forma masiva |
| 2026-12-10 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.83.4: FB-362 sueldos fijos sin recibo |
| 2026-12-10 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.83.4: FB-363 carga de la base de datos de sueldos (CBU, Plus septiembre, convenio por gremio) |
| 2026-12-10 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.4 (merge PR #102) |
| 2026-12-10 | — | — | 1 h 00 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-364 Plus por sector |
| 2026-12-11 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-365 labores de todas las campañas |
| 2026-12-11 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-366 labor de varios lotes como una sola |
| 2026-12-11 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-367 valor del contratista opcional y sugerido |
| 2026-12-11 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-368 totales en la tabla de sueldos |
| 2026-12-11 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-369 % del Plus guardados en otro mes |
| 2026-12-11 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-370 movimientos de stock con filtros |
| 2026-12-11 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-371 orden de los convenios del Plus |
| 2026-12-11 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-372 combustible sin anulados |
| 2026-12-11 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-373 cisterna a gasto del campo |
| 2026-12-11 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-374 «Otro» sin detalle obligatorio |
| 2026-12-11 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-375 ajuste del Plus |
| 2026-12-11 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-376/377 ficha a todo el ancho, centro de costo y solo Plus (L2) |
| 2026-12-11 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.83.5: FB-378 centro de costo de las movilidades |
| 2026-12-11 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.5 (merge PR #103) |
| 2026-12-11 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | | 2026-12-12 | — | — | 3 h 00 m | Interactivo | Desarrollo | 10 | v0.83.6: FB-379 canje de cereal (crédito, recibos, 10 %) y carga masiva de las cargas del PDF |
| 2026-12-12 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.6 (merge PR #104) |
| 2026-12-12 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-380/381/382 sueldo equivalente, neto a mano, sin sectores, archivo del Plus «Varios» |
| 2026-12-12 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-383 sueldos sin centavos |
| 2026-12-12 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-384/385 toneladas e ingreso con lo aplicado a contratos |
| 2026-12-12 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-386 duplicados al importar el PDF de combustible |
| 2026-12-12 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-387 borrar cargas definitivamente; FB-388 marcar todos los empleados |
| 2026-12-12 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.83.7: FB-389 chofer por CUIL/DNI/nombre; FB-390 importe del chofer en el archivo del banco |
| 2026-12-12 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.7 (merge PR #105) |
| 2026-12-12 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.83.8: FB-391 filtro por fecha en la carga masiva de combustible |
| 2026-12-12 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.83.8 (merge PR #106) |
| 2026-12-12 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.83.9: FB-392 importar PDF y borrar cargas solo administradores |
| 2026-12-12 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.83.9: FB-393 litros estimados con el crédito del canje |
| 2026-12-12 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.83.9: FB-394 menú sin «Resultados agrícolas» |
| 2026-12-12 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.83.9: FB-395 desaplicar egresos en masa; FB-396 ingreso con los kg aplicados de los egresos |
| 2026-12-12 | — | — | 1 h 40 m | Interactivo | Desarrollo | 10 | v0.84.0: FB-397 liquidar contratos eligiendo las CTG |
| 2026-12-12 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.84.0 (merge PR #107) |
| 2026-12-12 | — | — | 0 h 25 m | Interactivo | Soporte | 10 | v0.84.1: FB-398 detalle del error de ARCA |
| 2026-12-13 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.84.1 (merge PR #108) |
| 2026-12-13 | — | — | 0 h 20 m | Interactivo | Soporte | 10 | v0.84.2: FB-398 dirección nueva de la carta de porte de ARCA |
| 2026-12-13 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.84.2 (merge PR #109) |
| 2026-12-13 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.84.3: FB-399 totales en la cuenta del canje |
| 2026-12-13 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.84.3: FB-400 ingresos estimados por canje |
| 2026-12-13 | — | — | 2 h 10 m | Interactivo | Desarrollo | 10 | v0.84.4: FB-401..404 facturas del PDF, producto y último precio, remito y factura de las cargas |
| 2026-12-13 | — | — | 1 h 40 m | Interactivo | Desarrollo | 10 | v0.84.5: FB-405/406/407 CTG y kg al liquidar, base de kg de los servicios, egresos valorizados en Producción |
| 2026-12-13 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.84.5 (merge PR #110) |
| 2026-12-13 | — | — | 0 h 20 m | Interactivo | Soporte | 10 | v0.84.6: FB-408 saldo del acopio en orden de fecha |
| 2026-12-13 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.84.7: FB-409 insumos en los movimientos del acopio y en el canje |
| 2026-12-13 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.84.8: FB-410 quitar facturas y filtrar por fechas |
| 2026-12-13 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.84.9: FB-411 selección persistente; FB-412 recibo con monto por factura |
| 2026-12-13 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.84.9 (merge PR #111) |
| 2026-12-13 | — | — | 3 h 00 m | Interactivo | Desarrollo | 10 | v0.85.0: FB-413 importación masiva de ingresos y egresos de planta con control de viajes |
| 2026-12-13 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.85.0 (merge PR #112) |
| 2026-12-13 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.85.1: FB-414 recibo del canje en ventana emergente |
| 2026-12-13 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.85.2: FB-415 filtros en movimientos del acopio; revisión del agua destilada importada |
| 2026-12-13 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.85.3: FB-416 columnas y saldo en plata en los movimientos del acopio |
| 2026-12-13 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.85.4: FB-417 filtros de área y centro de costo en Empleados |
| 2026-12-14 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.85.4 (merge PR #113) |
| 2026-12-14 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.85.5: FB-418 total general con choferes en los sueldos del mes |
| 2026-12-14 | — | — | 1 h 40 m | Interactivo | Desarrollo | 10 | v0.85.6: FB-419/420 adelantos y pagos sobre el recibo, el Plus o el total; archivo del banco por pago y eligiendo a quiénes |
| 2026-12-14 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.85.7: FB-421 el archivo del banco registra el pago y recalcula lo que falta |
| 2026-12-14 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.85.8: FB-422 canje: facturas, pendiente de facturar y saldo en pesos |
| 2026-12-14 | — | — | 3 h 30 m | Interactivo | Desarrollo | 10 | v0.85.9: FB-423/424/425 servicios del comprador por CTG (lista por comprador, cálculo en el egreso), liquidación como el papel del comprador, kg por CTG, precio de las fijaciones y dólar comprador |
| 2026-12-14 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.85.9: FB-426 estado de resultados: servicios del comprador y descuentos por factor |
| 2026-12-14 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.86.0: FB-427 detalle de cada importe e indicador del estado de resultados en ventanas |
| 2026-12-14 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.86.0 (merge PR #114) |
| 2026-12-16 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.86.1: FB-428 merma en destino de los egresos con la tabla de humedad del cereal |
| 2026-12-16 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.86.1: FB-429 todo lo que devuelve ARCA de una CTG |
| 2026-12-16 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.86.2: FB-430 pantalla de servicios de los compradores con factura y dólar |
| 2026-12-16 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.86.3: FB-431 proveedor del acopio y filtro de canje |
| 2026-12-16 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.86.4: FB-432 ventana para cargar los remitos |
| 2026-12-16 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.86.5: FB-433 servicios del comprador de las CTG sin aplicar en el estado de resultados |
| 2026-12-16 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.86.6: FB-434 egresos sin servicios del comprador |
| 2026-12-16 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.86.6 (merge PR #115) |
| 2026-12-16 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | Video del parte de hacienda con voz y subtítulos (voz femenina argentina, pronunciación revisada) — fuera del repo |
| 2026-12-16 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.87.0: FB-435 importación masiva de contratos de venta |
| 2026-12-16 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.87.1: FB-436 litros aproximados del 10 % del canje |
| 2026-12-16 | — | — | 0 h 15 m | Interactivo | Consultas | 10 | Póliza de granizo de Nación Seguros: campos, cultivos, valores asegurados y costo por campo |
| 2026-12-16 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.87.2: FB-437 dólar del gasto agrícola actualizado hasta la fecha de pago |
| 2026-12-16 | — | — | 0 h 10 m | Interactivo | Desarrollo | 10 | v0.87.3: FB-438 ventanas del estado de resultados más angostas |
| 2026-12-16 | — | — | 0 h 10 m | Interactivo | Consultas | 10 | Tabla de merma de soja (Norma XVII) y rebajas de calidad, para copiar |
| 2026-12-16 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.87.4: FB-439/440 liquidación del contrato (factor %, flete $, fijaciones, dólar del día anterior, renglones, servicios descontados) |
| 2026-12-16 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.4 (merge PR #116) |
| 2026-12-16 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.87.5: FB-441 agregar un servicio nuevo de la lista a los egresos |
| 2026-12-16 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.87.6: FB-442 cotizaciones: filtro por día y encabezado fijo |
| 2026-12-16 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.6 (merge PR #117) |
| 2026-12-17 | — | — | 0 h 20 m | Interactivo | Consultas | 10 | Análisis de la LPG de Cargill (descuento comercial, factor, flete, neto) y de las condiciones comerciales de colza 26/27 |
| 2026-12-17 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.87.7: FB-443 comisión del comprador en la liquidación (antes del factor) y condiciones de la última liquidación |
| 2026-12-17 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.87.7: FB-444 servicios de los compradores por factura (filtro y totales) |
| 2026-12-17 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.87.7: FB-445 detalle del ingreso por granos más corto |
| 2026-12-18 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.7 (merge PR #118) |
| 2026-12-18 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.87.8: FB-446 comisión en % y paritaria por t liquidada en la liquidación |
| 2026-12-18 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.87.8: FB-447 alta de empleados L1 o L2 desde un botón |
| 2026-12-18 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.87.8: FB-448 pagar sueldos y adelantos sin caja |
| 2026-12-18 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.87.8: FB-449 % de los convenios: preguntar si se aplica a los vendedores |
| 2026-12-18 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.8 (merge PR #119) |
| 2026-12-18 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-450 Plus de un mes a mano en la ficha del empleado |
| 2026-12-18 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-451 eliminar lotes sin nada cargado |
| 2026-12-18 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-452 detalle del neto del contador al archivo del recibo |
| 2026-12-18 | — | — | 0 h 30 m | Interactivo | Despliegue/configuración | 10 | FB-454: ramas `dev`/`test` y reglas de los requerimientos de la Asociación de Cooperativas |
| 2026-12-18 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-455 ficha del empleado simplificada; la importación no cambia las fichas existentes |
| 2026-12-18 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-456 SAC liquidado aparte como «DIC26 SAC» |
| 2026-12-18 | — | — | 1 h 30 m | Interactivo | Despliegue/configuración | 10 | FB-453: rama `chore/migracion-vercel-neon` (Vercel + Neon sin reestructurar el código) |
| 2026-12-21 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-457 nuevo orden del cálculo de las liquidaciones de compradores |
| 2026-12-21 | — | — | 0 h 15 m | Interactivo | Desarrollo | 10 | v0.87.9: FB-458 pagar sueldos con el mismo importe a cada uno |
| 2026-12-21 | — | — | 0 h 10 m | Interactivo | Publicación | 10 | Publicación de v0.87.9 (merge PR #120 → dev, #121 → test, #122 → main) |
| 2026-12-21 | — | — | 0 h 25 m | Interactivo | Desarrollo | 10 | v0.87.10: FB-459 ajuste por redondeo en la liquidación del comprador |
| 2026-12-21 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.10 (merge PR #123 → dev, #124 → test, #125 → main) |
| 2026-12-21 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.87.11: FB-460 modificar liquidaciones y lista con el cálculo |
| 2026-12-21 | — | — | 0 h 30 m | Interactivo | Correcciones | 10 | v0.87.11: FB-461 archivo del banco de cada pago de sueldos |
| 2026-12-21 | — | — | 0 h 20 m | Interactivo | Correcciones | 10 | v0.87.11: FB-462 solo las fijaciones pendientes al liquidar |
| 2026-12-21 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.87.11: FB-463 varias deducciones en la liquidación del comprador |
| 2026-12-21 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | v0.87.11: FB-464 IVA en cada deducción |
| 2026-12-22 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.87.11 (merge PR #126 → dev, #127 → test, #128 → main) |
| 2026-12-23 | — | — | 3 h 30 m | Interactivo | Desarrollo | 10 | v0.88.0: FB-465 emitir y confirmar la carta de porte electrónica en ARCA |
| 2026-12-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.88.0 (merge PR #129 → dev, #130 → test, #131 → main) |
| 2026-12-23 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.88.1: FB-466 carta de porte de prueba (ambiente de pruebas de ARCA), botón a la vista en la ficha y plantas a mano |
| 2026-12-23 | — | — | 1 h 45 m | Interactivo | Desarrollo | 10 | v0.88.1: FB-467 pestaña «Cartas de porte» (emitir y emitidas, confirmar las que nos emiten) |
| 2026-12-23 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.88.1: FB-468 ver las sucursales usadas en ARCA |
| 2026-12-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.88.1 (merge PR #132 → dev, #133 → test, #134 → main) |
| 2026-12-23 | — | — | 4 h 00 m | Interactivo | Desarrollo | 10 | v0.89.0: FB-469 certificación electrónica de granos en ARCA (depósito, retiro, transferencia, preexistente, calidad y anulación) |
| 2026-12-23 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.89.0: FB-470 «Revisar sin emitir» en certificados y cartas de porte |
| 2026-12-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.89.0 (merge PR #135 → dev, #136 → test, #137 → main) |
| 2026-12-23 | — | — | 1 h 45 m | Interactivo | Desarrollo | 10 | v0.90.0: FB-471 remito interno de insumos por sucursal y remito de terceros en las labores |
| 2026-12-23 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.90.0: FB-472 sucursal de carta de porte desde el campo (0) y desde la planta (1) |
| 2026-12-23 | — | — | 0 h 30 m | Interactivo | Desarrollo | 10 | v0.90.0: FB-473 el acopio toma solo su proveedor (no se pide en cada movimiento) |
| 2026-12-23 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.90.0 (merge PR #138 → dev, #139 → test, #140 → main) |
| 2026-12-24 | — | — | 2 h 00 m | Interactivo | Desarrollo | 10 | v0.91.0: FB-474 confirmación de arribo con bruto, tara, humedad y mermas del cereal (neto) |
| 2026-12-24 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.91.0: FB-475 certificado de depósito: rubros de calidad y tarifas cada 100 kg (según el certificado de ejemplo) |
| 2026-12-27 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.91.0: FB-476 sueldos: a pagar de los choferes y total general con ellos |
| 2026-12-27 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.91.0: FB-477 sueldos: borrar un mes |
| 2026-12-27 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.91.0 (merge PR #141 → dev, #142 → test, #143 → main) |
| 2026-12-27 | — | — | 1 h 15 m | Interactivo | Desarrollo | 10 | v0.92.0: FB-478 SAC del Plus (mitad del Plus del mes en el SAC aparte) |
| 2026-12-27 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.92.0: FB-479 sueldos: el importe se guarda al salir del casillero; «Sin importe» en vez de «Pagado» |
| 2026-12-27 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.92.0: FB-480 sueldos: el total a pagar se redondea una sola vez (Plus con centavos) |
| 2026-12-27 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.92.0 (merge PR #144 → dev, #145 → test, #146 → main) |
| 2026-12-27 | — | — | 1 h 10 m | Interactivo | Desarrollo | 10 | v0.93.0: FB-481 sueldos: los choferes entran en el pago (total y archivo del recibo) |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.93.0 (merge PR #147 → dev, #148 → test, #149 → main) |
| 2026-12-28 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.94.0: FB-482 sueldos: resumen breve de cada pago |
| 2026-12-28 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.94.0: FB-483 archivo del banco (referencia con el mes, nota solo el nombre) y FB-484 choferes con una sola casilla, como los demás |
| 2026-12-28 | — | — | 2 h 30 m | Interactivo | Desarrollo | 10 | v0.95.0: FB-485 sueldos: liquidaciones finales aparte (LF: baja, Plus a mano, adelantos) |
| 2026-12-28 | — | — | 2 h 00 m | Interactivo | Desarrollo | 10 | v0.95.0: FB-486 sueldos: pregunta de desvinculaciones al subir el mes (pasan a «NOV26 LF», pendiente); sin fecha ni motivo de baja |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.95.0, con v0.94.0 (merge PR #150 → dev, #151 → test, #152 → main) |
| 2026-12-28 | — | — | 0 h 45 m | Interactivo | Desarrollo | 10 | v0.96.0: FB-487 sueldos: desvinculaciones en un popup con lista (agregar/quitar); regla de una sola versión por publicación |
| 2026-12-28 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.96.0: FB-488 sueldos: el Plus se recalcula solo al guardar los % de los convenios (vendedores) |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.96.0 (merge PR #153 → dev, #154 → test, #155 → main) |
| 2026-12-28 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.97.0: FB-489 sueldos: casilla de vendedores al cambiar de mes y meses cerrados sin recálculo; FB-490 SAC del Plus con el último Plus calculado |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.97.0 (merge PR #156 → dev, #157 → test, #158 → main) |
| 2026-12-28 | — | — | 0 h 40 m | Interactivo | Desarrollo | 10 | v0.98.0: FB-491 sueldos: motivo del % del Plus de cada empleado (vendedores, convenio, falta recalcular) |
| 2026-12-28 | — | — | 0 h 50 m | Interactivo | Desarrollo | 10 | v0.98.0: FB-492 sueldos: vendedores con dos opciones (Sí/No) en Convenios del Plus; prueba en modo producción |
| 2026-12-28 | — | — | 1 h 45 m | Interactivo | Desarrollo | 10 | v0.98.0: FB-493 sueldos: lista «sin variación del Plus» al importar el mes (quitar/agregar), migración aditiva |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.98.0 (merge PR #159 → dev, #160 → test, #161 → main) |
| 2026-12-28 | — | — | 0 h 35 m | Interactivo | Desarrollo | 10 | v0.99.0: FB-494 sueldos: buscador al escribir en el cartel de importación (desvinculaciones y sin variación del Plus) |
| 2026-12-28 | — | — | 1 h 30 m | Interactivo | Desarrollo | 10 | v0.99.0: FB-495 compras: orden de compra en pesos o dólares; costo del stock en pesos al recibir; migración aditiva |
| 2026-12-28 | — | — | 1 h 20 m | Interactivo | Desarrollo | 10 | v0.99.0: FB-496 stock: movimiento interno (consumo de la campaña repartido por hectáreas como gasto agrícola), migración aditiva |
| 2026-12-28 | — | — | 0 h 40 m | Interactivo | Compras | 10 | FB-495: moneda por artículo de la orden de compra (pesos o dólares), totales por moneda en pantalla, listado, PDF, reporte y exportación |
| 2026-12-28 | — | — | 0 h 20 m | Interactivo | Sueldos | 10 | FB-497 y FB-498: el mes de sueldos en Excel y filtros por mes y por pendientes |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.99.0 (merge PR #162 → dev, #163 → test, #164 → main) |
| 2026-12-28 | — | — | 0 h 25 m | Interactivo | Instalación | 10 | FB-499: el servidor no arrancaba con la v0.99.0 (migración de FB-496 repetida); migración idempotente y arreglo automático en el arranque |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.99.1 (merge PR #165 → dev, #166 → test, #167 → main) |
| 2026-12-28 | — | — | 1 h 00 m | Interactivo | Despliegue/configuración | 10 | FB-453: preparación de Vercel + Neon puesta al día con la v0.99.1 (ARCA de carta de porte y granos en el almacenamiento del servidor) e instructivo para quien administra Vercel, sin ejecutar nada |
| 2026-12-28 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.100.0 (merge PR #168 → dev, #169 → test, #170 → main) |
| 2026-12-29 | — | — | 0 h 15 m | Interactivo | Despliegue/configuración | 10 | FB-500: tareas de Vercel una vez por día para usar la cuenta personal |
| 2026-12-30 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.100.1 (merge PR #171 → dev, #172 → test, #173 → main) |
| 2026-12-30 | — | — | 0 h 20 m | Interactivo | Despliegue/configuración | 10 | Mudanza a Vercel + Neon guiada (datos pasados a Neon, proyecto en Vercel) y FB-501: Vercel no construía por el commit [sin-online] |
| 2026-12-30 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.100.2 (merge PR #174 → dev, #175 → test, #176 → main) |
| 2026-12-30 | — | — | 0 h 25 m | Interactivo | Despliegue/configuración | 10 | Mudanza a Vercel guiada: CRON_SECRET y DATABASE_URL corregidos, dominio erp.campofertilsrl.com (CNAME en eNom), secretos del backup en GitHub; FB-502: el backup no subía a Drive por la configuración copiada a mano |
| 2026-12-30 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.100.3 (merge PR #177 → dev, #178 → test, #179 → main) |
| 2026-12-30 | — | — | 0 h 40 m | Interactivo | Despliegue/configuración | 10 | Cierre de la mudanza: backup a Drive con base64, copia final del VPS a Drive, archivos de ARCA repasados a Neon y ERP_CLAVE_ARCHIVOS corregida en Vercel; tabla de merma del trigo; versión de prueba (rama Neon `test` y variables Preview de `test`); repaso de seguridad |
| 2026-12-31 | — | — | 0 h 20 m | Interactivo | Desarrollo | 10 | FB-503: «Se dejó en» vacío toma la humedad base del cereal en los ingresos de planta |
| 2026-12-31 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Publicación de v0.100.4 en la versión de prueba (merge PR #180 → dev, #181 → test) |
| 2026-12-31 | — | — | 0 h 05 m | Interactivo | Publicación | 10 | Paso de v0.100.4 a producción (merge PR #182 → test, #183 → main) |
| 2026-10-26 | 23:33 | 03:00 | 3 h 27 m | Usuaria | Carga de datos | 10 | Carga de información (20:33 a 00:00 hora de Argentina) |
| 2026-10-23 | 01:15 | 02:50 | 1 h 35 m | Usuaria | Carga de datos | 10 | Ingresó información y acomodó planillas para importar (km del GPS, combustible) |
| 2026-10-11 | 14:05 | 18:58 | (no se cuenta) | Usuaria | Carga de datos | 10 | Anulado a pedido de la usuaria: ese tiempo no se cuenta |
| 2026-09-28 | 00:24 | (en curso) | — | Usuaria | Pruebas y consultas | 10 | Prueba el sistema y hace consultas; corre hasta que avise que terminó |

> Los bloques del 25/09 anteriores a FB-005 se clasificaron por modo después (según si respondían a un mensaje de la usuaria o eran trabajo propio); la división fina entre categorías de esos bloques es aproximada al minuto.
> Etapa 3: en pausa 00:08–00:28 a pedido de la usuaria; retomada con su indicación e incluyendo FB-007.
