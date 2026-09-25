# Registro de horas reales

Tiempo medido con el reloj del entorno de desarrollo (hora **UTC**; Argentina = UTC−3).
Categorías (FB-003): **Desarrollo** · **Correcciones** · **Pruebas automáticas** · **Despliegue/configuración** · **Espera** (esperando una acción humana; NO se suma al trabajo activo).

## Resumen acumulado (trabajo activo)

| Categoría | Tiempo |
|---|---|
| Desarrollo | 0 h 42 m |
| Correcciones | 0 h 05 m |
| Pruebas automáticas | 0 h 14 m |
| Despliegue/configuración | 0 h 19 m |
| **Total trabajo activo** | **1 h 20 m** |
| Espera (no contabilizada) | 0 h 04 m |

## Detalle

| Fecha | Inicio | Fin | Duración | Categoría | Etapa | Actividad |
|---|---|---|---|---|---|---|
| 2026-09-25 | 22:50 | 22:53 | 0 h 03 m | Despliegue/configuración | — | Análisis del pedido, decisión de repositorio, intento de crear repo |
| 2026-09-25 | 22:53 | 22:55 | (0 h 02 m) | Espera | — | Usuaria crea el repositorio |
| 2026-09-25 | 22:55 | 22:56 | 0 h 01 m | Despliegue/configuración | — | Conexión del repo y commit inicial |
| 2026-09-25 | 22:56 | 22:58 | (0 h 02 m) | Espera | — | Esperando confirmación para empezar |
| 2026-09-25 | 22:58 | 23:14 | 0 h 16 m | Desarrollo | 0 + 1 | Arquitectura, modelo de datos, auth, 11 módulos, UI |
| 2026-09-25 | 23:14 | 23:17 | 0 h 03 m | Correcciones | 1 | Formularios que se vaciaban tras un error; detección de duplicados |
| 2026-09-25 | 23:17 | 23:20 | 0 h 03 m | Pruebas automáticas | 1 | 37 pruebas + 23 controles en navegador |
| 2026-09-25 | 23:20 | 23:21 | 0 h 01 m | Despliegue/configuración | 1 | Documentación, CI, push |
| 2026-09-25 | 23:23 | 23:31 | 0 h 08 m | Desarrollo | 2 | Modelo de viajes, tarifas, zonas, retornos; servicio y cálculos |
| 2026-09-25 | 23:31 | 23:40 | 0 h 09 m | Despliegue/configuración | — | Entorno local Docker, compose de producción, scripts de Windows (FB-002) |
| 2026-09-25 | 23:40 | 23:44 | 0 h 04 m | Pruebas automáticas | — | Stack Docker completo, iniciar/detener/backup/restaurar/diagnosticar/actualizar, 23 controles en navegador sobre Docker |
| 2026-09-25 | 23:44 | 23:48 | 0 h 04 m | Despliegue/configuración | — | Documentación de despliegue/migración, CI con Docker |
| 2026-09-25 | 23:48 | 23:49 | 0 h 01 m | Despliegue/configuración | 2 | Integración del entorno local en la rama de Etapa 2 |
| 2026-09-25 | 23:49 | 23:51 | 0 h 02 m | Desarrollo | 2 | Pantallas de viajes, retornos, app del chofer, exportación, dashboard |
| 2026-09-25 | 23:51 | 23:52 | 0 h 01 m | Pruebas automáticas | 2 | 21 pruebas nuevas (58 en total) |
| 2026-09-25 | 23:52 | 23:53 | 0 h 01 m | Desarrollo | 2 | Datos demo con 30 viajes, panel en Configuración |
| 2026-09-25 | 23:53 | 23:55 | 0 h 02 m | Pruebas automáticas | 2 | 21 controles en navegador (Etapa 2) + regresión Etapa 1 |
| 2026-09-25 | 23:55 | 23:57 | 0 h 02 m | Correcciones | 2 | Hora en 24 h, menú del chofer, umbral de alerta de parado |

> Nota: entre 23:48 y 23:57 los bloques de Etapa 2 son cortos y alternados; la suma por categoría es aproximada al minuto.
> El bloque 22:58–23:20 se registró originalmente como un solo bloque de 22 min; su división por
> categoría es una estimación. Desde 23:23 las categorías se registran en el momento.
