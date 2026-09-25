# CLAUDE.md — ERP Agro-Transporte

Referencia permanente para cualquier sesión que trabaje en este repositorio.
Ante una contradicción entre este archivo y el código, **el código manda** (y se señala).

## Acuerdos con la usuaria
- **Autonomía total**: se trabaja por etapas superpuestas (ver README). Se commitea, pushea,
  despliega y se empieza la etapa siguiente sin esperar aprobación. Solo se frena ante una
  acción humana inevitable (crear cuentas, credenciales, definiciones de negocio no inferibles):
  en ese caso se indica EXACTAMENTE qué hacer.
- La usuaria no es programadora: nada de comandos manuales si los puede ejecutar Claude.
- **Registrar horas reales** en `docs/horas.md` en cada entrega (FB-001).
- Feedback → `docs/feedback.md` (ID, tipo, prioridad, estado, solución, versión).
- Cada entrega: migraciones, pruebas, build, prueba de humo en navegador, despliegue, lista corta
  de qué probar, subir versión (`package.json`) y registrar en `docs/cambios.md`.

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
- Git: `main` = versión de pruebas desplegada. Trabajo grande en ramas y merge cuando compila y pasa pruebas.
