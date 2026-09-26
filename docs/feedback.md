# Registro de feedback

Tipos: BUG · MEJORA · CAMBIO · NUEVO REQUERIMIENTO — Prioridad: Alta · Media · Baja —
Estados: PENDIENTE · EN PROCESO · RESUELTO · VALIDADO

| ID | Fecha | Etapa | Descripción | Tipo | Prioridad | Estado | Solución | Versión |
|---|---|---|---|---|---|---|---|---|
| FB-001 | 2026-09-25 | General | Registrar las horas reales que lleva ejecutar el proyecto | NUEVO REQUERIMIENTO | Media | RESUELTO | `docs/horas.md`, actualizado en cada entrega | v0.1.0 |
| FB-002 | 2026-09-25 | General | Cambio de estrategia: desarrollo y pruebas en entorno LOCAL con Docker; sin Netlify/Neon/hosting/dominio; automatización total con lanzadores (iniciar, detener, actualizar, backup, restaurar, diagnosticar); preparado para VPS | CAMBIO | Alta | RESUELTO | Docker Compose (app + PostgreSQL 17, volúmenes persistentes), scripts PowerShell + `.bat`, compose de producción con Caddy/HTTPS, capa de almacenamiento, CI con Docker. Etapa 2 continúa sobre esta base | v0.1.1 |
| FB-003 | 2026-09-25 | General | Registrar horas separadas por categoría (desarrollo, correcciones, pruebas automáticas, despliegue/configuración, espera) | MEJORA | Media | RESUELTO | `docs/horas.md` reestructurado | v0.1.1 |
| FB-004 | 2026-09-26 | General | En la PC de la usuaria, INICIAR ERP no encuentra Docker | BUG | Alta | EN PROCESO | Los scripts ahora buscan Docker también en sus carpetas de instalación (aunque el PATH de la ventana no esté actualizado), si falta `winget` descargan e instalan Docker Desktop y Git directamente, y avisan cuándo hay que reiniciar la PC. v0.2.2: en la PC el comando docker existe pero no se encontraba Docker Desktop → se busca también junto al comando, en el registro y en el menú Inicio, se prueba `docker desktop start` y, si la instalación quedó incompleta, PREPARAR la reinstala. ACTUALIZAR ahora funciona aunque Docker no esté andando. Pendiente confirmar en la PC | v0.2.2 |
| FB-005 | 2026-09-26 | General | Registrar por separado las horas en que Claude trabaja solo ejecutando y las horas de interacción con la usuaria | MEJORA | Media | RESUELTO | `docs/horas.md` con dos bloques: autónomo e interactivo | v0.2.1 |
| FB-006 | 2026-09-26 | General | Hablar siempre en español | CAMBIO | Alta | RESUELTO | Todas las respuestas y avisos en español (también en CLAUDE.md) | v0.2.2 |
| FB-007 | 2026-09-26 | Administración | Permisos por usuario organizados en módulos y, dentro de cada módulo, por ítems | NUEVO REQUERIMIENTO | Alta | RESUELTO | Excepciones por usuario (agregar/quitar) sobre el rol; matriz módulo → ítem → acción en roles y usuarios | v0.3.0 |
