# Registro de cambios

## v0.1.1 — Entorno local con Docker (2026-09-25)
- Nueva estrategia (FB-002): el ERP corre en la PC con Docker Desktop (app + PostgreSQL 17 con volúmenes persistentes).
- Lanzadores de doble clic: `ERP.bat` (menú), INICIAR, DETENER, ACTUALIZAR (con backup previo y vuelta atrás automática), BACKUP, RESTAURAR, DIAGNOSTICAR, PREPARAR (instala Git/Docker).
- La versión visible ahora incluye etapa y entorno: `ERP v0.1.1 · Etapa 1 · Entorno local de pruebas`.
- Preparado para VPS: `docker-compose.production.yml` con HTTPS automático (Caddy), guía en `docs/despliegue.md`.
- Capa de almacenamiento de archivos (local / futuro S3). Cookie de sesión segura según el protocolo real.
- Se retiraron la configuración de Netlify y el backup de Neon.

## v0.1.0 — Etapa 1: base operativa (2026-09-25)
- Autenticación con sesiones seguras, bloqueo por intentos fallidos.
- Usuarios, roles (7 roles base + nuevos) y matriz de permisos por módulo/acción.
- Clientes, proveedores, campos (con contrato/alquiler), lotes, campañas.
- Flota: camiones, acoplados, otros equipos (modelo único extensible), estados configurables con historial y días parado.
- Choferes con licencia y datos de liquidación.
- Dashboard con indicadores y alertas (licencias, contratos, equipos parados).
- Auditoría completa con antes/después; exportación CSV; versión visible en la app.
- Datos demo marcados y borrables. CI y backups automáticos preparados.
