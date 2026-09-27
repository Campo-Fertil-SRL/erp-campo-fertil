# Arquitectura

## Decisión general: monolito modular en Next.js

Una sola aplicación **Next.js 16 (App Router) + TypeScript** contiene interfaz y lógica de servidor:

- **Server Components** para leer datos (se renderizan en el servidor, sin API intermedia).
- **Server Actions** para escribir (formularios). Next valida el origen de la petición (protección CSRF).
- **Route Handlers** (`src/app/api/...`) solo donde hace falta una URL: exportación CSV, salud, y en el futuro la app del chofer y la integración con ARCA.
- **PostgreSQL** con **Prisma 7** (generador `prisma-client`, driver adapter `@prisma/adapter-pg`).

Motivos: un solo despliegue, un solo repositorio, sin microservicios, fácil de mantener y de alojar gratis.

## Capas

```
src/
  app/                 páginas (UI) y server actions — delgadas: validan permiso y delegan
    (app)/[entidad]/   ABM genérico para todas las entidades maestras
    (app)/usuarios|roles|auditoria|configuracion
    login/             autenticación
    api/               exportar CSV, salud
  lib/                 lógica de negocio (testeable sin Next)
    auth-core.ts       login, sesiones, bloqueo por intentos, chequeo de permisos
    auth.ts            capa Next: cookies, redirecciones, requerirPermiso()
    entidades/         definición declarativa + validación + servicio de ABM + presentación
    flota.ts           estados de equipo, historial, días parado
    usuarios.ts        usuarios y permisos por rol
    auditoria.ts       registro de operaciones (antes/después)
    permisos-catalogo.ts  catálogo módulo × acción y permisos iniciales por rol
  components/          UI reutilizable
prisma/                schema, migraciones, seed base, datos demo
tests/                 Vitest (unitarias + integración contra base de prueba)
```

## Entidades declarativas

Clientes, proveedores, campos, lotes, campañas, camiones, acoplados, otros equipos, choferes,
tipos y estados de equipo se definen **una sola vez** en `src/lib/entidades/catalogo.ts`
(campos, tipos, obligatorios, opciones, relaciones, columnas del listado, búsqueda).
A partir de esa definición se obtienen automáticamente: listado con búsqueda/filtros/paginación,
alta, edición, baja lógica, exportación CSV, validación (idéntica en navegador y servidor) y auditoría.
Las reglas específicas (ej. superficie productiva ≤ total) están en `validacion.ts`.

Los módulos transaccionales (viajes, liquidaciones, compras, finanzas…) tienen servicios propios.

## Seguridad

- Contraseñas con **bcrypt** (11 rondas). Política mínima: 8 caracteres, letras y números.
- Sesiones en base de datos: token aleatorio de 256 bits en cookie `HttpOnly`, `Secure` (producción), `SameSite=Lax`, 12 h. En la base se guarda solo el **hash SHA-256** del token.
- Bloqueo de 15 min tras 5 intentos fallidos (persistido en base: funciona con varias instancias serverless). Mensaje de error genérico (no revela si el email existe) y tiempo de respuesta igualado.
- Límite por conexión (IP): 20 intentos fallidos en 15 min bloquean esa conexión aunque pruebe emails distintos (en memoria; alcanza para una instancia). Los ingresos fallidos quedan en la auditoría (sin la contraseña).
- **Mi cuenta**: cada usuario cambia su contraseña (exige la actual) y ve/cierra sus sesiones abiertas; cambiarla cierra las demás sesiones.
- **RBAC por permiso**, nunca por nombre de rol: cada página y cada acción de servidor llama a `requerirPermiso("modulo.accion")`. Ocultar botones es solo comodidad. Una prueba automática (`seguridad-etapa10.test.ts`) revisa el código y falla si alguna acción de servidor o endpoint de `/api` no verifica sesión y permiso.
- El rol Administrador siempre tiene todos los permisos y no se puede editar; siempre debe quedar al menos un administrador activo.
- Desactivar un usuario o cambiarle la contraseña cierra sus sesiones.
- Encabezados de seguridad: `Content-Security-Policy` (todo desde el propio ERP, sin scripts de terceros, sin iframes), `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (sin cámara, micrófono ni ubicación), `Cross-Origin-Opener-Policy`; HSTS en producción (Caddy). Exportación CSV protegida contra inyección de fórmulas.
- Descarga de backups: solo nombres generados por el ERP (sin rutas), permiso `configuracion.configurar`, auditada.
- Errores: el usuario ve un mensaje claro sin detalles técnicos y un código; el detalle queda en el registro del servidor.
- Secretos solo en variables de entorno; `.env` fuera del repositorio.

## Entornos

| Entorno | Dónde | Base |
|---|---|---|
| Desarrollo (Claude) | sesión de desarrollo | PostgreSQL local `erp_dev` |
| Pruebas automáticas | sesión y GitHub Actions | `erp_test` (se exige "test" en el nombre) + entorno Docker completo en CI |
| Pruebas (usuaria) | **PC Windows con Docker Desktop** (`INICIAR ERP`) | PostgreSQL 17 en contenedor, volumen `erp_pgdata` |
| Producción (futuro) | VPS con Docker + Caddy (HTTPS) | PostgreSQL 17 en contenedor |

La misma imagen Docker (`Dockerfile`) sirve para todos los entornos; solo cambian las variables de `.env`.
Archivos adjuntos: capa de almacenamiento intercambiable (`src/lib/almacenamiento.ts`, local o S3).
