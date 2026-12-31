# Instructivo: pasar el ERP de Campo Fértil a Vercel + Neon (FB-453)

Para la persona que administra el proyecto **erp-campo-fertil** en Vercel. Hoy el ERP de trabajo es
**erp.campofertilsrl.com** (VPS de Hostinger). La copia de Vercel (`erp-campo-fertil.vercel.app`) tiene el programa al día,
pero **no tiene base de datos** (`/api/salud` dice `"base":"error"`), así que nadie puede entrar.

> **Mientras no se haga la mudanza, en esa copia no se carga nada.** Arrancaría con una base vacía y lo que se cargue
> ahí no aparece en el VPS (ni al revés).

El detalle técnico completo está en `docs/despliegue.md`, sección «4 quinquies». Acá van los pasos en orden.

## 0. Antes de empezar
- Elegir un día y horario sin uso del sistema (la mudanza deja el VPS detenido unos minutos).
- Plan de Vercel: se usa la cuenta **personal (Hobby)**, gratuita (FB-500). Con ese plan el dólar se actualiza una vez
  por día (18 h) y los recordatorios salen una vez por día (7 h); el dólar también se puede actualizar a mano desde
  Cotizaciones. Ojo: Vercel pide el plan **Pro** para uso comercial y puede pausar un proyecto de empresa en Hobby; para
  pasar a Pro más adelante no hay que cambiar nada del sistema.
- Cuenta en **Neon** (neon.tech).
- Acceso a la consola del VPS (para el paso 3) y al DNS del dominio en Hostinger (para el paso 6).

## 1. Publicar la preparación en `main`
La preparación está en la rama **`chore/vercel-neon`** (repositorio andylema10-svg/erp-agro-transporte, al día con la
v0.99.1). Se publica como una versión más del ERP (dev → test → main y copia a Campo-Fertil-SRL/erp-campo-fertil). En el
VPS no cambia nada visible: los certificados de ARCA y la cuenta de mail siguen en su carpeta, y la única migración nueva
solo agrega una tabla vacía (`archivos_servidor`).

## 2. Neon: crear la base
1. Crear un proyecto con **PostgreSQL 17**, región **AWS São Paulo**.
2. Crear una rama de base **`test`** (preproducción) *después* del paso 3, como copia de `main`.
3. Anotar, de cada rama, las dos direcciones: la **pooled** (dice `-pooler`) y la **directa**.

## 3. Llevar los datos del VPS a Neon (consola del VPS)
```
cd /opt/erp && bash scripts/vps/llevar-a-neon.sh
```
Pide la dirección **directa** de Neon (rama `main`) sin guardarla en ningún archivo, detiene el ERP del VPS (sus datos
quedan intactos), hace un backup verificado, copia todo a Neon (hay que escribir `RESTAURAR` para confirmar) y pasa los
certificados de ARCA y la cuenta de mail, cifrados. Al final muestra la clave **`ERP_CLAVE_ARCHIVOS`** (queda también en
`/root/erp-clave-archivos.txt`): guardarla en un lugar seguro.

Para volver atrás en cualquier momento (el VPS sigue con sus datos):
```
cd /opt/erp && docker compose -f docker-compose.yml -f docker-compose.production.yml up -d
```

## 4. Vercel: variables de entorno
En el proyecto, *Settings → Environment Variables* (nunca en GitHub ni en archivos):

| Variable | Production | Preview (rama `test`) |
|---|---|---|
| `DATABASE_URL` | Neon `main`, *pooled* | Neon `test`, *pooled* |
| `DATABASE_URL_MIGRACIONES` | Neon `main`, directa | Neon `test`, directa |
| `ERP_CLAVE_ARCHIVOS` | la que mostró el paso 3 | otra distinta |
| `CRON_SECRET` | 32 caracteres o más, al azar | — |
| `APP_ENV` | `Producción` | `PRUEBAS (test)` |
| `COOKIE_SECURE` | `1` | `1` |
| `DB_POOL_MAX` | `5` | `5` |
| `SEED_ADMIN_PASSWORD` | la misma del VPS | una de pruebas |

Después, *Deployments → Redeploy* de `main`. Al compilar, Vercel aplica solo las migraciones que falten (nunca resetea).

## 4 bis. Versión de prueba (rama `test`)
- Neon: rama `test` creada desde `production` con los datos («Branch data and schema», sin borrado automático). Para
  volver a tener los datos del día de producción: rama `test` → *Reset from parent*.
- Vercel: las variables de la tabla de arriba para *Preview* con la rama `test` (*Preview Branches → test*), nunca
  marcando Production. `ERP_CLAVE_ARCHIVOS` distinta: la prueba no puede leer el certificado real de ARCA.
- Dirección fija: https://erp-campo-fertil-git-test-campo-fertil.vercel.app (pide entrar con la cuenta de Vercel).
  `/api/salud` dice `"entorno":"PRUEBAS (test)"`.
- Flujo: «publicá» instala en `dev` y `test` (solo prueba); «pasalo a producción» pasa `test` → `main`.

## 5. Probar antes de cambiar el dominio
- `https://erp-campo-fertil.vercel.app/api/salud` tiene que decir `"base":"ok"` y la misma versión que el VPS.
- Entrar con un usuario de siempre y revisar un par de pantallas con datos conocidos (por ejemplo Sueldos y Compras).
- En *Configuración → ARCA*, que figuren los certificados.

## 6. Dominio
En Vercel *Settings → Domains* agregar `erp.campofertilsrl.com`; en el DNS de Hostinger cambiar el registro `erp` por el
**CNAME** que indique Vercel. El HTTPS lo pone Vercel solo.

## 7. Backups
En GitHub, en el repositorio **privado** andylema10-svg/erp-agro-transporte (en uno público GitHub apaga las tareas
programadas a los 60 días sin cambios), *Settings → Secrets and variables → Actions*: secretos `NEON_DATABASE_URL`
(directa, sin `-pooler`) y `RCLONE_CONF` (el contenido de `/root/.config/rclone/rclone.conf` del VPS; también sirve la
salida de `base64 -w0 /root/.config/rclone/rclone.conf`, que es una sola línea y no se rompe al copiarla), y la variable
`BACKUP_NEON_ACTIVO=1`. Probarlo una vez con *Actions → Backup de la base… → Run workflow*: el archivo aparece en la
carpeta «Backups ERP» del Drive.

## Límites de Vercel
- Los archivos que se suben para importar (planillas, PDF) no pueden pesar más de **4,5 MB**.
- Neon pone la base en pausa cuando no se usa: el primer ingreso después de un rato tarda unos segundos más.
