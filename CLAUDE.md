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
- **Una sola versión por publicación** (pedido de la usuaria, 28/12/2026): mientras no se publique, todos los cambios nuevos se juntan en la MISMA versión pendiente (una sola entrada en `docs/cambios.md` y un solo número en `package.json`), aunque sean pedidos distintos. Se sube el número solo para el primer cambio después de una publicación.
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

## Requerimientos de la Asociación de Cooperativas (FB-454, OBLIGATORIOS desde el 18/12/2026)
Todo cambio nuevo cumple la guía «Requerimientos del proyecto» que pasó la usuaria (resumida acá). Por decisión
de la usuaria **no se reestructura lo existente** (sigue Next.js + el código actual); se aplica a lo que se crea o se
reescribe:
- **Git:** ramas base `main` (producción, la que instala el servidor), `test` (preproducción) y `dev` (desarrollo).
  Cada cambio en una rama desde `dev` con prefijo y nombre literal: `feat/…`, `fix/…`, `chore/…`, `refactor/…`
  (ej. `feat/plus-manual-borrar-lotes-detalle-banco`). Al «publicá»: PR rama → `dev` y `dev` → `test`: queda SOLO en la
  versión de prueba de Vercel (https://erp-campo-fertil-git-test-campo-fertil.vercel.app, base Neon `test`). Recién
  cuando la usuaria dice «pasalo a producción»: `test` → `main` (erp.campofertilsrl.com). Siempre merge, nunca
  `push --force` ni borrar ramas base. Los `[sin-online]` de horas van a `main` como siempre (solo docs: Vercel no construye).
- **Estilos:** prohibido Tailwind en código NUEVO. CSS nativo, un `.css` por componente o pantalla (clases BEM:
  `bloque__elemento--variante`), consumiendo SOLO las variables de `src/app/variables.css` (sin colores ni medidas
  sueltas). **Mobile First**: estilos base para celular y `@media (min-width: …)` para agrandar; nunca `max-width`
  como estrategia. Lo existente en Tailwind se pasa a CSS nativo recién cuando se reescribe esa parte.
- **Componentes** (`src/components/`): agnósticos al negocio, todo por props, con variantes (`variant="default" |
  "action" | "danger"…`) y wrappers para repetir hermanos (ej. `Card` + `CardWrapper`).
- **Tipado:** interfaces en `src/interfaces/<nombre>.interface.ts` (una por archivo, exportadas); tipos genéricos en
  `src/types/`. No declarar en el componente tipos que se usen en más de un lugar.
- **Datos estáticos** (textos, listados, opciones de menú) en `src/data/<nombre>.data.ts`, tipados; nunca dentro del
  componente. Hooks propios en `src/hooks/`, funciones puras en `src/utils/`, llamadas externas (ARCA, cotizaciones,
  mail) en `src/services/` cuando se creen o reescriban.
- **Pantallas:** las rutas siguen en `src/app/` (en Next.js una carpeta `src/pages` activaría el enrutador viejo); una
  pantalla compleja se divide en una subcarpeta `secciones/` al lado de su `page.tsx`.
- **Imágenes:** WebP, siempre con `alt`, `width` y `height`, y `loading="lazy"` si no están en la vista inicial.
- **Pendiente de la usuaria (no se puede desde acá):** reglas de protección de `main`/`test`/`dev` en GitHub (sin
  borrado ni force push) y SonarQube/SonarCloud (requiere cuenta y token).
- **No aplicado por decisión de la usuaria:** el stack React + Vite (sigue Next.js 16) y la separación frontend/backend.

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
