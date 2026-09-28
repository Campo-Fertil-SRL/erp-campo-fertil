# Entornos, despliegue, backups y migración

> **Estrategia vigente (FB-002):** el ERP se desarrolla, ejecuta y prueba en **entorno local con Docker**.
> No se usa Netlify, Neon ni hosting pago por ahora. Todo queda preparado para mover el mismo
> sistema a un VPS (Hostinger, DigitalOcean, AWS, Azure u otro con Docker) **sin reescribir nada**.

## 1. Cómo funciona localmente

```
Windows ─ Docker Desktop ─ Docker Compose (proyecto "erp")
                             ├── app  (Next.js + Node 22)      → http://localhost:3000
                             └── db   (PostgreSQL 17)          → solo accesible desde la app
Volúmenes persistentes:  erp_pgdata (base)   erp_archivos (adjuntos)
Carpetas del proyecto:   backups/  logs/  (no se suben a GitHub)
```

- La PC solo necesita **Docker Desktop** y **Git** (los instala `PREPARAR ERP`). Node, npm, Prisma y
  PostgreSQL corren **dentro** de los contenedores.
- Al arrancar, la app aplica **migraciones pendientes** (`prisma migrate deploy`, nunca resetea) y
  sincroniza permisos y catálogos base (idempotente).
- Detener o reiniciar **no borra datos**: la base vive en el volumen `erp_pgdata`.

### Lanzadores (doble clic, en la carpeta del proyecto)

| Archivo | Qué hace |
|---|---|
| `ERP.bat` | Menú con todas las opciones |
| `INICIAR ERP.bat` | Primera vez: prepara la PC. Luego: inicia Docker si está apagado, levanta base y app, aplica migraciones, verifica salud y abre el navegador. Si el puerto 3000 está ocupado elige otro solo. |
| `DETENER ERP.bat` | `docker compose stop` (conserva todo) |
| `ACTUALIZAR ERP.bat` | Backup previo → descarga de GitHub → construcción → migraciones → comprobación. Si algo falla vuelve a la versión anterior. Se niega a actuar si hay archivos del programa modificados localmente. |
| `BACKUP ERP.bat` | `pg_dump` verificado en `backups/erp_backup_AAAA-MM-DD_HHMM.sql` + retención |
| `RESTAURAR ERP.bat` | Lista backups, pide elegir y escribir RESTAURAR, hace backup de seguridad, restaura, verifica. Si falla, vuelve solo al estado anterior. |
| `DIAGNOSTICAR ERP.bat` | Docker, contenedores, base, app, migraciones, puertos, espacio, último backup, errores recientes → resumen OK / ADVERTENCIA / ERROR |
| `PREPARAR ERP.bat` | Revisa Windows, PowerShell, Git, Docker, Compose, puertos, espacio y archivos; instala Git/Docker con `winget` (pide permiso de administrador solo para eso); conecta la carpeta con GitHub; crea accesos directos en el Escritorio |

Los scripts están en `scripts/windows/` (PowerShell 5.1+). Se ejecutan con `-ExecutionPolicy Bypass`
**solo para ese proceso**: no cambian la política global ni el registro, el firewall ni variables del sistema.
Cada ejecución deja un registro en `logs/` (se conservan los últimos 60).

### Configuración (`.env`)

`INICIAR ERP` crea `.env` la primera vez a partir de `.env.example`, con contraseñas aleatorias, y
guarda el usuario/clave inicial del ERP en `CREDENCIALES-INICIALES.txt`. Ninguno de los dos se sube a GitHub.
Variables: ver `.env.example` (puerto `ERP_PUERTO`, acceso desde la red local con `ERP_BIND=0.0.0.0`,
retención de backups `BACKUP_RETENCION_DIAS`, almacenamiento `STORAGE_DRIVER`).

## 2. Backup

- **Automático diario** (desde v0.10.0): el servicio `backup` de `docker-compose.yml` (script `docker/backup-automatico.sh`) hace un backup `erp_auto_AAAA-MM-DD_HHMM.sql` cada `BACKUP_CADA_HORAS` (24 por defecto). Si la PC estuvo apagada, lo hace apenas vuelve a estar prendida (revisa cada hora). Conserva los últimos `BACKUP_AUTO_CONSERVAR` (14) automáticos y nunca toca los manuales. Solo lee la base.
- **Copia fuera de la PC** (recomendado): en el `.env`, `BACKUP_COPIA_DIR=C:/Users/<usuario>/OneDrive/Backups ERP` (o una carpeta de Google Drive para escritorio). Cada backup automático se copia también ahí, y OneDrive/Drive lo sube a la nube. Tras cambiar el `.env`, ejecutar `INICIAR ERP`.
- **Estado visible**: *Configuración → Backups* muestra el último backup, si el automático funcionó, si hay copia externa, y permite descargar un backup (solo con `configuracion.configurar`, queda auditado). Si no hay backup en 48 h o el automático falla, aparece una alerta en el centro de alertas y en `DIAGNOSTICAR ERP`.
- Manual: `BACKUP ERP`. Además, antes de cada actualización (`erp_pre_actualizacion_…`) y de cada restauración (`erp_pre_restauracion_…`).
- Formato SQL plano de PostgreSQL (`pg_dump --no-owner --no-privileges`), se verifica que termine con “dump complete”.
- Retención: se borran los de más de `BACKUP_RETENCION_DIAS` (30 por defecto) pero **siempre** quedan los 5 más recientes.
- Recomendación: además de la copia externa automática, guardar una vez por semana un backup en un pendrive.
- **Restauración verificada**: en la Etapa 10 se restauró un backup automático en una base vacía y se comprobaron las cantidades de registros (viajes, usuarios, comprobantes) contra el original.

## 3. Restore

`RESTAURAR ERP`: elegir el archivo, escribir RESTAURAR. Internamente: backup de seguridad →
detener app → vaciar el esquema → cargar el backup → iniciar app (aplica migraciones más nuevas si el
backup era de una versión anterior) → verificar. En Linux/VPS el equivalente manual es:
```bash
docker compose exec -T db psql -U erp -d erp -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker compose exec -T db psql -U erp -d erp -v ON_ERROR_STOP=1 -f /backups/erp_backup_XXXX.sql
docker compose restart app
```

## 4. Migración de PostgreSQL a otro equipo o servidor

1. En la PC: `BACKUP ERP` → copiar el `.sql` de `backups/`.
2. En el destino: instalar el proyecto (sección 5), copiar el `.sql` a su carpeta `backups/`.
3. Restaurar (sección 3). Las migraciones pendientes se aplican solas al iniciar la app.

## 5. Despliegue en un VPS (Hostinger, DigitalOcean, AWS, Azure…)

Requisitos: Linux (Ubuntu 24.04 recomendado), 2 GB de RAM mínimo, Docker Engine con Compose.
```bash
# 1) Docker
curl -fsSL https://get.docker.com | sh
# 2) Proyecto
git clone https://github.com/andylema10-svg/erp-agro-transporte.git /opt/erp && cd /opt/erp
cp .env.example .env   # completar POSTGRES_PASSWORD, SEED_ADMIN_PASSWORD, APP_ENV=Producción, ERP_DOMINIO
mkdir -p backups       # copiar aquí el backup a restaurar, si lo hay
# 3) Iniciar con HTTPS automático
docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build
```
`docker-compose.production.yml` agrega **Caddy** como proxy: obtiene y renueva el certificado HTTPS
(Let's Encrypt) solo, redirige http→https y no publica el puerto 3000 ni la base.
Actualizaciones en el VPS: `git pull && docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build`
(previo `pg_dump`). Los backups automáticos funcionan igual en el VPS (servicio `backup`); para la copia externa conviene montar un disco o sincronizar `backups/` con un almacenamiento de objetos.

## 6. Dominio

Comprar el dominio → crear un registro **A** apuntando a la IP del VPS → poner `ERP_DOMINIO=erp.midominio.com.ar`
en `.env` → reiniciar con el comando de la sección 5. No requiere cambios de código.

## 7. HTTPS

Automático con Caddy en cuanto el dominio apunta al VPS (puertos 80 y 443 abiertos). La cookie de sesión
se marca `Secure` automáticamente cuando la conexión llega por HTTPS.

## 8. Archivos adjuntos

Capa `src/lib/almacenamiento.ts`: en la base solo se guardan claves relativas (`viajes/2026/09/<uuid>.jpg`),
nunca rutas de Windows. Local: volumen `erp_archivos`. En un VPS: mismo volumen (incluirlo en los backups
con `docker run --rm -v erp_archivos:/d -v $PWD/backups:/b alpine tar czf /b/archivos.tgz -C /d .`)
o un servicio compatible S3 cambiando `STORAGE_DRIVER`.

## 8 bis. Velocidad de las actualizaciones (FB-035)

La imagen se construye con BuildKit guardando la caché de paquetes (`/root/.npm`) y de compilación de Next.js (`.next/cache`) entre versiones; `.dockerignore` excluye documentación, pruebas y scripts de Windows, así que una versión que solo cambia esos archivos no recompila. Si Docker Hub no responde, la construcción de respaldo (constructor clásico) usa una copia temporal del Dockerfile sin las cachés.

## 9. Verificación continua

GitHub Actions (`.github/workflows/ci.yml`) en cada push: tipos, pruebas automáticas, build, sintaxis de
los scripts PowerShell y **construcción real de la imagen Docker + arranque del entorno completo +
persistencia tras reinicio + backup**.

## Historial de decisiones

- 2026-09-25: se evaluaron Netlify + Neon para pruebas en la nube; **descartado** por decisión de la usuaria (FB-002) a favor de entorno local con Docker y migración futura a VPS.
