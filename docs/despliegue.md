# Despliegue, entornos y backups

## Proveedores elegidos (verificado 2026-09)

| Necesidad | Proveedor | Plan | Por qué |
|---|---|---|---|
| Aplicación | **Netlify** | Free (US$0) | Permite uso comercial; HTTPS y URL `*.netlify.app` incluidas; soporta Next.js (SSR, server actions). Límite: 300 créditos/mes (≈ 20 despliegues de producción o ≈ 15 GB de tráfico); al agotarse, el sitio se pausa hasta el mes siguiente. Funciones: 10 s máx. |
| Base de datos | **Neon** (PostgreSQL) | Free (US$0) | 0,5 GB por proyecto, 100 CU-h/mes, se “duerme” tras 5 min sin uso (primer acceso tarda ~1 s), restauración a un punto en el tiempo solo de **6 h**. |
| Backups | **GitHub Actions** | incluido | `pg_dump` diario, guardado 30 días como artefacto. |

Descartados: **Vercel Hobby** (prohíbe uso comercial y puede dar de baja proyectos sin aviso);
**Render Free** (la base gratuita se borra a los 30 días).

Para producción real conviene pasar a planes pagos (Netlify Personal/Pro y Neon Launch),
sobre todo por el historial de restauración y por no depender del tope de créditos.

## Configuración del entorno de PRUEBAS

- Netlify construye **solo la rama `main`** (`netlify.toml` → `ignore`), para no gastar créditos.
- Comando de build: `npm run build:deploy` = `prisma generate` → `prisma migrate deploy` → seed base (idempotente) → `next build`. Las migraciones se aplican solas en cada despliegue y **nunca resetean** la base.
- Variables de entorno en Netlify (Site configuration → Environment variables):
  - `DATABASE_URL`: cadena de conexión de Neon (**sin** “pooled”; con `sslmode=require`).
  - `NEXT_PUBLIC_APP_ENV`: `Pruebas`
  - `SEED_ADMIN_PASSWORD`: contraseña inicial del usuario `admin@erp.local` (solo se usa la primera vez).
- Chequeo: `https://<sitio>.netlify.app/api/salud` devuelve versión y estado de la base.

## Dominio propio (futuro)

Netlify → Domain management → Add a domain. No requiere cambios de código.

## Backups y restauración

**No hay backup automático suficiente por defecto** (Neon Free: 6 h de historial). Por eso:

1. Workflow `.github/workflows/backup.yml`: todos los días 03:17 (ARG) hace `pg_dump` y lo guarda 30 días.
   Requiere el secreto `BACKUP_DATABASE_URL` en GitHub (Settings → Secrets and variables → Actions).
   También se puede correr a mano: pestaña Actions → “Backup base de datos” → Run workflow.
2. Descargar un backup: Actions → ejecución → Artifacts → `backup-…` (zip con `erp-AAAAMMDD-HHMM.dump`).
3. Restaurar (sobre una base **vacía** nueva, nunca sobre la de uso sin probar antes):
   ```bash
   pg_restore --no-owner --no-privileges -d "postgresql://…/base_nueva" erp-AAAAMMDD-HHMM.dump
   ```
   Luego apuntar `DATABASE_URL` de Netlify a la base restaurada y volver a desplegar.
4. Para un error de las últimas 6 h, Neon permite restaurar la rama a un instante previo desde su consola (Branches → Restore).

## Antes de pasar a producción

- `npm run db:demo:borrar` en la base de producción (o empezar de una base limpia sin demo).
- Cambiar la contraseña del administrador y crear usuarios nominales.
- `NEXT_PUBLIC_APP_ENV=Producción`.
