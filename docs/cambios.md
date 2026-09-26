# Registro de cambios

## v0.2.2 — Docker Desktop instalado en otra ubicación (2026-09-26)
- Búsqueda de Docker Desktop junto al comando docker, en el registro de Windows y en el menú Inicio; arranque alternativo con `docker desktop start`.
- Si la instalación de Docker quedó incompleta, PREPARAR ERP la reinstala sola.
- ACTUALIZAR ERP descarga la nueva versión aunque Docker no esté funcionando; la instalación se completa (con backup previo) en el próximo INICIAR ERP.

## v0.2.1 — Detección e instalación de Docker (2026-09-26)
- INICIAR/PREPARAR encuentran Docker Desktop aunque la ventana no tenga el PATH actualizado.
- Si la PC no tiene `winget`, Docker Desktop y Git se descargan e instalan directamente.
- Aviso claro cuando hace falta reiniciar la PC después de instalar Docker.

## v0.2.0 — Etapa 2: viajes (2026-09-25)
- Viajes con numeración automática, asignación de camión, acoplado y chofer (sin superposición de viajes en curso).
- 9 estados con historial (fecha, hora, usuario, observación); el estado del camión y del acoplado se actualiza solo.
- Tarifas por tonelada, km o viaje, con vigencia y criterios (cliente, origen, destino, producto, zona): se aplica la más específica y el viaje guarda una copia (los históricos no cambian). Cotización en vivo al cargar el viaje.
- Kilómetros estimados, reales, cargados y vacíos; zonas configurables (local, regional, larga distancia) con km máximo y alerta de recorridos excepcionales.
- Retornos: vuelta vinculada a la ida, regreso vacío o sin retorno; circuito con km productivos, ingresos, costos y margen; alerta de camiones fuera de zona sin retorno.
- Gastos del viaje (peajes, viáticos, otros) que se anulan sin borrarse; comisión preliminar del chofer; margen con su composición.
- App del chofer para el celular: sus viajes, avanzar estados, informar toneladas/km, cargar peajes y viáticos, observaciones.
- Orígenes y destinos, productos transportados y parámetros configurables. Exportación CSV de viajes.
- Datos demo desde Configuración: 30 viajes con retornos, lugares, tarifas y usuario chofer demo.
- Correcciones: hora en formato 24 h; “Mis viajes” solo visible para choferes; alertas de equipo parado con umbral configurable.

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
