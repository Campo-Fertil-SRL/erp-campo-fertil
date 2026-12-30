# Entornos, despliegue, backups y migración

> **Estrategia vigente (FB-055, reemplaza FB-002):** dos entornos con **una sola base de código**.
>
> | Entorno | Para qué | Aplicación | Base | Archivos adjuntos | Etiqueta en el ERP |
> |---|---|---|---|---|---|
> | **LOCAL** | desarrollo, pruebas internas, migraciones, diagnóstico, respaldo de portabilidad | Docker (`docker-compose.yml`) | PostgreSQL en Docker (volumen `erp_pgdata`) | disco (volumen `erp_archivos`) | `LOCAL` |
> | **PRUEBAS ONLINE** | que la usuaria y otras personas prueben desde cualquier lugar | Netlify (`netlify.toml`), URL `*.netlify.app` | Neon (PostgreSQL estándar) | no se guardan (`STORAGE_DRIVER=ninguno`) | `PRUEBAS ONLINE` |
> | **PRODUCCIÓN (futuro)** | uso real | Docker en un VPS (Hostinger u otro) con `docker-compose.production.yml` | PostgreSQL en Docker o gestionado | disco o S3 | `Producción` |
>
> Entre entornos cambian **solo variables de entorno** (`DATABASE_URL`, `APP_ENV`, `STORAGE_DRIVER`, `COOKIE_SECURE`, `DB_POOL_MAX`…).
> No se usa ninguna función propietaria de Netlify ni de Neon (sin Netlify Functions/Blobs/Identity propias ni APIs de Neon):
> Netlify solo compila y sirve la misma app Next.js; Neon es un PostgreSQL al que se llega con una URL estándar.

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

## 4 bis. PRUEBAS ONLINE: Netlify + Neon (FB-055)

### Cómo funciona
```
GitHub (main + ramas) ──► Netlify (compila la misma app Next.js) ──► https://<sitio>.netlify.app
                                   │ build: prisma generate → migraciones → catálogos → (demo si la base está vacía) → next build
                                   ▼
                              Neon (PostgreSQL 17 estándar)   ←  backups a la PC con «ERP.bat → 10»
```
- `netlify.toml` define el build (`npm run build:netlify`) y las variables **no secretas** por contexto
  (`APP_ENV=PRUEBAS ONLINE`, `STORAGE_DRIVER=ninguno`, `COOKIE_SECURE=1`, `DB_POOL_MAX`). Las secretas se cargan
  en Netlify (Site configuration → Environment variables), nunca en Git:
  `DATABASE_URL` (Neon, conexión *pooled*), `DATABASE_URL_MIGRACIONES` (opcional, conexión directa),
  `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `DEMO_PASSWORD`, `ERP_DEMO_AUTO=1`.
- Netlify entrega las variables de `netlify.toml` **solo al compilar**, no a las funciones que atienden las pantallas:
  por eso `next.config.ts` fija al compilar (solo cuando compila Netlify) `APP_ENV`, `STORAGE_DRIVER`, `COOKIE_SECURE`
  y `DB_POOL_MAX`. Nunca secretos. En Docker/VPS se siguen leyendo al ejecutar.
- **Acceso de visitantes**: Netlify crea los proyectos nuevos como *privados* (solo cuentas invitadas). El ERP tiene su
  propio login, así que se deja público: Project configuration → Access & security → Visitor access → sin protección.
- `scripts/netlify/preparar-base.mjs` hace en el build lo mismo que `docker/entrypoint.sh` en Docker:
  `prisma migrate deploy` (nunca resetea, con reintentos por si la base "despierta"), sincroniza permisos/catálogos y,
  con `ERP_DEMO_AUTO=1`, carga **datos demo solo si la base no tiene ningún dato** (nunca toca una base con datos).
- Las **Deploy Previews** (un PR a `main`) no migran la base de pruebas salvo que tengan una base propia y
  `MIGRAR_EN_PREVIEW=1` para ese contexto (evita que código no aprobado cambie la base que usan los demás).

### Flujo de trabajo y ahorro de créditos
1. Se desarrolla en una **rama** y se abre un **PR a `main`** → Netlify arma una **Deploy Preview** (URL propia) para probar.
2. Correcciones = más commits en la misma rama (misma Preview).
3. Versión estable → merge a `main` con **versión nueva** en `package.json` → **Production Deploy**.
- `scripts/netlify/ignorar-build.sh` (comando `ignore`) evita construir cuando solo cambió documentación, pruebas,
  lanzadores o archivos de Docker, y en **producción** solo construye si cambió la versión o el commit dice `[online]`
  (`[sin-online]` lo evita siempre). Cada deploy se anota en `docs/netlify-consumo.md`.
- Sin middleware ni funciones de borde (nada corre en cada request estático); sin sondeos periódicos desde el
  navegador; estáticos con caché larga; PDFs y reportes se generan solo a pedido.
- En Netlify conviene dejar **Branch deploys: ninguno** (solo `main` y Deploy Previews).

### Neon (PostgreSQL de pruebas)
- Un proyecto Neon; la base `neondb` es la de **PRUEBAS ONLINE**. Arrancó con datos DEMO; desde el 30/09 (FB-059) la
  usuaria decidió cargarle los **datos reales** de la PC: `ERP.bat → 4` (backup local) y `ERP.bat → 11` (restaurar ese
  backup en la base online: backup previo de la online, confirmación RESTAURAR, todo o nada). Probado restaurando un
  backup local en una base con un usuario **sin permisos de superusuario** (como Neon). Con datos reales: backups con
  `ERP.bat → 10`, claves fuertes, un usuario propio por persona (no compartir los `@demo.erp`).
- **Limpiar las pruebas online** (FB-060): `ERP.bat → 12` deja solo choferes, unidades y campos (con usuarios,
  configuración, listas y auditoría) y borra movimientos, clientes, proveedores, tarifas y artículos. Cuenta, hace
  backup verificado, pide escribir BORRAR y lo aplica en una sola transacción (`scripts/db/limpiar-dejar-maestros.sql`).
- **Borrar campos para volver a importarlos** (FB-075): `ERP.bat → 13`, en la PC o en las pruebas online. Borra campos,
  lotes, siembras, labores, cosechas, gastos agrícolas, usos ganaderos y comisiones agrícolas; conserva el resto. Mismo
  procedimiento: conteo, backup verificado, BORRAR, una sola transacción (`scripts/db/limpiar-agricultura.sql`).
- Opcional: una segunda base o *branch* para las Deploy Previews (en ese contexto `DATABASE_URL` distinta y `MIGRAR_EN_PREVIEW=1`).
- El desarrollo diario usa el PostgreSQL local; Neon no se usa como base de desarrollo.
- Neon suspende la base cuando no se usa: el primer ingreso después de un rato tarda unos segundos más.
- **Región**: las funciones de Netlify corren en **AWS us-east-2 (Ohio)** (cambiarla requiere plan pago). La base Neon
  tiene que estar en la **misma región** (*AWS US East 2 (Ohio)*): el Dashboard hace cientos de consultas y con la base
  en San Pablo (~140 ms por consulta) tardaba más de 30 s y fallaba; en la misma región tarda ~1 s.

### Usuarios demo (clave: `DEMO_PASSWORD`)
`administrador@demo.erp`, `administracion@demo.erp`, `logistica@demo.erp`, `campo@demo.erp`, `consulta@demo.erp`
(y `chofer.demo@erp.local` para la app del chofer). Se crean con los datos demo, se **regeneran** o **eliminan**
desde Configuración (solo lo marcado como demo; los datos reales nunca se tocan).

### Datos demo
Configuración → Datos de demostración: **Cargar**, **Regenerar** (borra solo lo demo y lo vuelve a cargar) y
**Eliminar**. Automático solo en una base vacía (`ERP_DEMO_AUTO=1`).

## 4 ter. Backups portables (`backup-db` / `restore-db`)

- **Windows (doble clic):** `ERP.bat` → **4/5** base local; **10/11** base de pruebas online. La dirección de Neon se
  pide una vez (sin mostrarse) y queda en `.env.pruebas` (fuera de Git). Los backups online quedan en `backups\online`.
  Se usa `pg_dump`/`psql` de la imagen oficial `postgres:17-alpine` (solo hace falta Docker).
- **Linux / VPS / cualquier equipo:** `scripts/db/backup-db.sh` y `scripts/db/restore-db.sh`
  (sin `DB_URL` = base local de Docker Compose; con `DB_URL=postgresql://…` = base remota autorizada).
- Restaurar siempre: **backup previo verificado de la base destino → confirmación escribiendo RESTAURAR → restauración
  en una sola transacción** (si falla, no se aplica nada).
- Los backups **nunca** van a Git (`/backups/` en `.gitignore`); para tenerlos fuera de la PC, `BACKUP_COPIA_DIR` (OneDrive/Drive).
- No se depende solo de la recuperación propia de Neon.

## 4 quater. Migración de Netlify + Neon a un VPS (Hostinger u otro)
1. **Exportar:** `ERP.bat → 10` (backup de la base online).
2. **Crear PostgreSQL destino:** en el VPS con `docker compose -f docker-compose.yml -f docker-compose.production.yml up -d` (sección 5).
3. **Restaurar:** copiar el `.sql` a `backups/` del VPS y `scripts/db/restore-db.sh backups/archivo.sql`.
4. **Variables:** `.env` del VPS (`POSTGRES_PASSWORD`, `SEED_ADMIN_PASSWORD`, `APP_ENV=Producción`, `ERP_DOMINIO`).
5. **Contenedor:** el mismo `Dockerfile` de siempre.
6. **Almacenamiento:** `STORAGE_DRIVER=local` (volumen) o S3 cuando se implemente.
7. **HTTPS:** Caddy lo obtiene solo (sección 7).
8. **Dominio:** registro A a la IP del VPS (sección 6).
Sin cambios de código.

## 4 quinquies. Producción en Vercel + Neon (FB-453, rama `chore/migracion-vercel-neon`)

Mudanza del servidor propio (Hostinger) a la nube **sin reestructurar el código**: la misma app Next.js entera
(pantallas y backend juntos) va a **Vercel**; la base va a **Neon** (PostgreSQL estándar). No hace falta Render.

```
GitHub (Campo-Fertil-SRL/erp-campo-fertil)
  main ──► Vercel Production  ──► erp.campofertilsrl.com  ──► Neon (rama «main» de la base)
  test ──► Vercel Preview     ──► <proyecto>-git-test-….vercel.app ──► Neon (rama «test» de la base)
  dev / feat/… ──► Vercel Preview (sin migrar ninguna base)
```

### Qué cambia respecto del VPS
| Tema | VPS (Docker) | Vercel + Neon |
|---|---|---|
| Certificados de ARCA, tickets, cuenta de mail | carpeta `storage/` | tabla `archivos_servidor`, **cifrados** con `ERP_CLAVE_ARCHIVOS` (`src/lib/archivosServidor.ts`) |
| Firma de ARCA (clave, pedido, CMS) | Node (`src/lib/arca/cripto.ts`, sin el programa openssl) | igual |
| Dólar cada hora / recordatorios cada 15 min | temporizadores del servidor (`instrumentation.ts`) | **Vercel Cron** (`vercel.json` → `/api/cron/…`, con `CRON_SECRET`) |
| Migraciones | al arrancar el contenedor | al compilar (`npm run build:vercel` → `scripts/netlify/preparar-base.mjs`): solo producción y la rama `test` |
| Backups | servicio `backup` + Drive (`drive-subir.sh`) | historial propio de Neon + **GitHub Actions** todas las noches a Drive (`.github/workflows/backup-neon.yml`) |
| Región | Hostinger | Vercel `gru1` (São Paulo, `vercel.json`); crear la base Neon también en **São Paulo** |

### Pasos (una sola vez)
1. **Neon:** crear el proyecto (PostgreSQL 17, región AWS São Paulo). Crear una rama de base **`test`** para preproducción.
   De cada rama se necesitan dos direcciones: la *pooled* (con `-pooler`) y la directa.
2. **Mudar los datos** (en la consola del VPS): `cd /opt/erp && bash scripts/vps/llevar-a-neon.sh`. Pide la dirección
   **directa** de Neon (rama `main`), detiene el ERP del VPS (sus datos quedan intactos), hace backup verificado, copia
   todo a Neon (pide escribir RESTAURAR), pasa los certificados de ARCA y el mail cifrados y muestra la clave
   `ERP_CLAVE_ARCHIVOS` (queda también en `/root/erp-clave-archivos.txt`). Volver atrás:
   `docker compose -f docker-compose.yml -f docker-compose.production.yml up -d`.
3. **Vercel:** *Add New → Project* → importar `Campo-Fertil-SRL/erp-campo-fertil` (detecta `vercel.json`).
   Plan: hoy la cuenta **personal (Hobby)** (FB-500): las tareas programadas corren una vez por día (dólar 21 UTC,
   recordatorios 10 UTC, `vercel.json`). Vercel pide **Pro** para uso comercial; con Pro se puede volver a
   `5 * * * *` (dólar) y `*/15 * * * *` (recordatorios).
   En *Settings → Environment Variables* (nunca en Git):

   | Variable | Production | Preview (rama `test`) |
   |---|---|---|
   | `DATABASE_URL` | Neon `main`, *pooled* | Neon `test`, *pooled* |
   | `DATABASE_URL_MIGRACIONES` | Neon `main`, directa | Neon `test`, directa |
   | `ERP_CLAVE_ARCHIVOS` | la que mostró el paso 2 | otra distinta |
   | `CRON_SECRET` | 32+ caracteres al azar | — |
   | `APP_ENV` | `Producción` | `PRUEBAS (test)` |
   | `COOKIE_SECURE` / `DB_POOL_MAX` | `1` / `5` | `1` / `5` |
   | `SEED_ADMIN_PASSWORD` | la del VPS | una de pruebas |
4. **Rama `test` con datos:** en Neon, la rama `test` se crea como copia de `main` (después del paso 2) y se puede
   «resetear desde main» cuando se quiera volver a probar con datos actuales.
5. **Dominio:** en Vercel *Settings → Domains* agregar `erp.campofertilsrl.com`; en el DNS (Hostinger) cambiar el
   registro de `erp` por el **CNAME** que indique Vercel. HTTPS lo pone Vercel solo.
6. **Backups a Drive:** en GitHub *Settings → Secrets and variables → Actions*: secretos `NEON_DATABASE_URL` (directa,
   `main`) y `RCLONE_CONF` (el contenido de `~/.config/rclone/rclone.conf` del VPS, remoto `gdrive`), y la variable
   `BACKUP_NEON_ACTIVO=1`. Probarlo una vez con *Actions → Backup de la base… → Run workflow*.

### Límites a tener en cuenta
- Vercel acepta envíos de hasta **4,5 MB** por pedido: las planillas o PDF más grandes no se pueden importar en la nube.
- Neon suspende la base sin uso: el primer ingreso después de un rato tarda unos segundos más.
- `ignoreCommand` (`scripts/vercel/ignorar-build.sh`) no construye si solo cambió documentación o el commit dice `[sin-online]`.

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

### Instalación guiada en Hostinger (FB-108)
Scripts en `scripts/vps/` (como root, en `/opt/erp`):
1. **Acceso al repositorio (privado):** en la terminal del VPS se crea una clave de solo lectura
   (`ssh-keygen -t ed25519 -N "" -f ~/.ssh/erp_github`) y su parte pública se agrega como *deploy key* (solo lectura) del repositorio.
2. **Instalar:** `git clone git@github.com:andylema10-svg/erp-agro-transporte.git /opt/erp && cd /opt/erp && bash scripts/vps/instalar.sh`
   → Docker, firewall (22/80/443), `.env` con contraseñas aleatorias (chmod 600) y arranque con HTTPS. Sin dominio usa
   `<ip>.sslip.io`; con dominio: `bash scripts/vps/instalar.sh erp.midominio.com.ar` (después del registro A).
3. **Traer los datos de Neon:** `bash scripts/vps/traer-de-neon.sh` (pide la dirección de Neon sin mostrarla; backup, RESTAURAR, todo o nada).
4. **Actualizar:** `bash scripts/vps/actualizar.sh` (backup previo verificado —se guardan los últimos 10 y se copia a Google Drive si está conectado— + `git pull` + reconstrucción).
   **Automático (FB-137):** `bash scripts/vps/auto-activar.sh` (una sola vez) programa `/etc/cron.d/erp-actualizar`: cada 5 minutos `scripts/vps/auto-actualizar.sh` mira si `main` tiene algo nuevo; si es código, corre `actualizar.sh` (backup + actualización); si es solo documentación (`[sin-online]`), solo baja los archivos. Resultado en `backups/estado-actualizacion.txt` y `/var/log/erp-actualizar.log`. Para desactivarla: `rm /etc/cron.d/erp-actualizar`.
5. **Copia en la PC:** `ERP.bat → 10` hace un backup en el servidor y lo baja a `backups\servidor` por SSH (llave
   `%USERPROFILE%\.ssh\erp_servidor`; la primera vez se autoriza pegando un comando en la consola web).
6. **Backup diario a Google Drive:** `ERP.bat → 14` (una vez) conecta el Drive con rclone (el permiso de Google se pide
   en la PC con rclone para Windows y se pasa al servidor por SSH; acceso solo a lo que crea el ERP) y programa `scripts/vps/drive-subir.sh` todas las noches
   (00:30 AR) → carpeta «Backups ERP», 30 días. Estado: `backups/estado-drive.txt`; registro: `/var/log/erp-drive.log`.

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
- 2026-09-29: **cambio de estrategia (FB-055):** LOCAL (Docker) para desarrollo + PRUEBAS ONLINE en Netlify + Neon con datos demo, sin dependencias propietarias; producción futura en VPS (Hostinger u otro) con Docker.

### Hostinger (preparado, sin contratar)
Plan sugerido: VPS KVM 2 (2 vCPU, 8 GB, 100 GB NVMe), Ubuntu 24.04, ubicación São Paulo. Pasos: sección 5 + 4 quater.
