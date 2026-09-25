# Registro de feedback

Tipos: BUG · MEJORA · CAMBIO · NUEVO REQUERIMIENTO — Prioridad: Alta · Media · Baja —
Estados: PENDIENTE · EN PROCESO · RESUELTO · VALIDADO

| ID | Fecha | Etapa | Descripción | Tipo | Prioridad | Estado | Solución | Versión |
|---|---|---|---|---|---|---|---|---|
| FB-001 | 2026-09-25 | General | Registrar las horas reales que lleva ejecutar el proyecto | NUEVO REQUERIMIENTO | Media | RESUELTO | `docs/horas.md`, actualizado en cada entrega | v0.1.0 |
| FB-002 | 2026-09-25 | General | Cambio de estrategia: desarrollo y pruebas en entorno LOCAL con Docker; sin Netlify/Neon/hosting/dominio; automatización total con lanzadores (iniciar, detener, actualizar, backup, restaurar, diagnosticar); preparado para VPS | CAMBIO | Alta | RESUELTO | Docker Compose (app + PostgreSQL 17, volúmenes persistentes), scripts PowerShell + `.bat`, compose de producción con Caddy/HTTPS, capa de almacenamiento, CI con Docker. Etapa 2 continúa sobre esta base | v0.1.1 |
| FB-003 | 2026-09-25 | General | Registrar horas separadas por categoría (desarrollo, correcciones, pruebas automáticas, despliegue/configuración, espera) | MEJORA | Media | RESUELTO | `docs/horas.md` reestructurado | v0.1.1 |
