# CLAUDE.md — ERP Agro-Transporte

Referencia permanente para cualquier sesión que trabaje en este repositorio.
Ante una contradicción entre este archivo y el código, **el código manda** (y se señala).

## Acuerdos con la usuaria
- **Hablar SIEMPRE en español** (respuestas, avisos intermedios, documentación, mensajes de los scripts) — FB-006.
- **Autonomía total**: se trabaja por etapas superpuestas (ver README). Se commitea, pushea
  y se empieza la etapa siguiente sin esperar aprobación. Solo se frena ante una
  acción humana inevitable (crear cuentas, credenciales, definiciones de negocio no inferibles):
  en ese caso se indica EXACTAMENTE qué hacer.
- La usuaria no es programadora: nada de comandos manuales si los puede ejecutar Claude.
- **Registrar horas reales** en `docs/horas.md` en cada entrega (FB-001).
- Feedback → `docs/feedback.md` (ID, tipo, prioridad, estado, solución, versión).
- **PR solo al publicar** (FB-253): se trabaja en la rama, se verifica en local con `npm run verificar` y se sube la rama; el PR a `main` se abre recién cuando la usuaria dice «publicá», justo antes del merge (las verificaciones de GitHub corren con el PR y cuestan minutos). No abrir PR por cada cambio.
- Cada entrega: migraciones, pruebas, build, prueba de humo en navegador, despliegue, lista corta
  de qué probar, subir versión (`package.json`) y registrar en `docs/cambios.md`.

## Entorno (FB-002, vigente)
- Se trabaja en **local con Docker** (Windows + Docker Desktop). Producción hoy: VPS de Hostinger con Docker.
  **FB-453:** se prepara la mudanza a **Vercel + Neon** (rama `chore/migracion-vercel-neon`, guía en despliegue.md
  §4 quinquies) sin reestructurar el código. Repositorio: Campo-Fertil-SRL/erp-campo-fertil, ramas `main`
  (producción), `test` (preproducción) y `dev` (desarrollo); ramas de trabajo `feat/`, `fix/`, `chore/`, `refactor/`.
- La usuaria no ejecuta comandos: todo lo que deba correr en su PC va en los scripts de `scripts/windows/`
  (lanzadores `.bat` en la raíz). Si hace falta algo nuevo en su PC, se agrega a esos scripts.
- Nunca `docker compose down -v`, `docker volume rm`, `DROP DATABASE/SCHEMA` automáticos sobre datos reales;
  si algo destructivo es imprescindible: explicar, backup verificado, confirmación.
- Scripts .ps1: compatibles con PowerShell 5.1, guardados en UTF-8 **con BOM** y CRLF; `-ExecutionPolicy Bypass` solo por proceso.
- Versión visible: `package.json` → `version` y `erp.etapa`; entorno por `APP_ENV`.
- Horas en `docs/horas.md` separadas en: desarrollo, correcciones, pruebas automáticas, despliegue/configuración, espera.

## Pendientes técnicos conocidos
- Prisma 7 + `pg` 8 emiten un aviso de "consultas en paralelo en el mismo cliente" dentro de algunos guardados anidados (interno de Prisma). No afecta hoy; NO actualizar `pg` a la versión 9 hasta que Prisma lo resuelva.

## Reglas técnicas
- Stack: Next.js 16 + TypeScript + Prisma 7 (`prisma-client`, adapter pg) + PostgreSQL. Monolito modular.
- Autorización SIEMPRE en servidor con `requerirPermiso("modulo.accion")`; nunca por nombre de rol.
  Nuevos módulos: agregarlos a `src/lib/permisos-catalogo.ts` (el seed los sincroniza) y a `src/lib/nav.ts`.
- Maestros simples: declararlos en `src/lib/entidades/catalogo.ts` (ABM, validación, CSV y auditoría gratis).
- Nunca borrar información económica: baja lógica o anulación, con auditoría.
- Históricos: snapshots de tarifas, comisiones, precios y costos; nunca recalcular operaciones cerradas.
- Una operación económica se registra una sola vez; sus efectos se generan automáticamente.
- Migraciones: aditivas; en despliegue solo `prisma migrate deploy`. Nunca `migrate reset` sobre datos reales.
- Pruebas: `npm test` usa la base `erp_test` (nunca la de desarrollo). Correr todo antes de cada push a `main`.
- Datos demo con `es_demo = true`, borrables con `npm run db:demo:borrar`.
- Git: `main` = versión que la usuaria instala con ACTUALIZAR ERP (siempre verde en CI). Trabajo grande en ramas y merge cuando compila y pasa pruebas.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
