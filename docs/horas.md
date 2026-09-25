# Registro de horas reales

Tiempo real de ejecución del proyecto, medido con el reloj del entorno de
desarrollo (hora UTC; Argentina = UTC−3). Se registra cada bloque de trabajo
con hora de inicio y fin, y se actualiza en cada entrega.

- **Trabajo de Claude**: tiempo en que el desarrollo estuvo efectivamente en
  ejecución (análisis, código, pruebas, despliegue).
- **Espera**: tiempo esperando una acción humana (crear repo, cuentas, feedback).
  No se suma al trabajo de Claude.

| # | Fecha (UTC) | Inicio | Fin | Duración | Etapa | Actividad |
|---|---|---|---|---|---|---|
| 1 | 2026-09-25 | 22:50 | 22:53 | 0 h 03 m | Preparación | Análisis del pedido, preguntas de ubicación/autonomía, intento de crear repo |
| — | 2026-09-25 | 22:53 | 22:55 | (espera) | Preparación | Usuaria crea el repositorio en GitHub |
| 2 | 2026-09-25 | 22:55 | 22:56 | 0 h 01 m | Preparación | Conexión del repo, commit inicial |
| 3 | 2026-09-25 | 22:58 | 23:20 | 0 h 22 m | Etapa 0 + 1 | Arquitectura, modelo de datos, auth, 11 módulos, pruebas (37 automáticas + 23 en navegador), docs, CI, backups |
| 4 | 2026-09-25 | 23:23 | en curso | — | Etapa 2 | Viajes, tarifas, zonas, retornos, app del chofer |

**Total trabajo de Claude hasta ahora:** 0 h 26 m (Etapa 0 + Etapa 1 completas).

> Nota: los bloques 1 y 2 están reconstruidos a partir de las marcas de
> tiempo de git y de los archivos (el primer registro exacto es el commit
> inicial, 22:55:42 UTC). Desde el bloque 3 se registran en el momento.
