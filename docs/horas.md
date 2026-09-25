# Registro de horas reales

Tiempo medido con el reloj del entorno de desarrollo (hora **UTC**; Argentina = UTC−3).
Categorías (FB-003): **Desarrollo** · **Correcciones** · **Pruebas automáticas** · **Despliegue/configuración** · **Espera** (esperando una acción humana; NO se suma al trabajo activo).

## Resumen acumulado (trabajo activo)

| Categoría | Tiempo |
|---|---|
| Desarrollo | 0 h 26 m |
| Correcciones | 0 h 03 m |
| Pruebas automáticas | 0 h 09 m |
| Despliegue/configuración | 0 h 18 m |
| **Total trabajo activo** | **0 h 56 m** |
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

> El bloque 22:58–23:20 se registró originalmente como un solo bloque de 22 min; su división por
> categoría es una estimación. Desde 23:23 las categorías se registran en el momento.
