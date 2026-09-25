# ERP Agro-Transporte

ERP web integral para una empresa que combina **producción agrícola**, **transporte de cargas**
con flota propia y **administración**. Toda la información está relacionada para obtener
trazabilidad y rentabilidad real por campo, lote, campaña, camión, chofer y viaje.

Versión actual: ver `package.json` (se muestra en la app como `ERP vX.Y.Z — Entorno`).

## Estado

| Etapa | Contenido | Estado |
|---|---|---|
| 0 | Análisis, arquitectura, modelo de datos | ✅ |
| 1 | Base operativa: auth, usuarios, roles/permisos, clientes, proveedores, campos, lotes, campañas, camiones, acoplados, otros equipos, choferes, auditoría, dashboard | ✅ v0.1.0 |
| 2 | Viajes, estados, tarifas, km, zonas, retornos | En desarrollo |
| 3–10 | Agricultura, liquidaciones, flota, compras/stock, finanzas, costos, reportes, optimización | Pendiente |

## Desarrollo local

Requisitos: Node 22+, PostgreSQL 16+.

```bash
cp .env.example .env          # completar DATABASE_URL y SEED_ADMIN_PASSWORD
npm install
npx prisma migrate deploy     # aplica migraciones (nunca resetea)
npm run db:generate
npm run db:seed               # roles, permisos, admin, catálogos
npm run db:seed:demo          # opcional: datos ficticios (marcados es_demo)
npm run dev                   # http://localhost:3000
```

Usuario inicial: `admin@erp.local` con la contraseña de `SEED_ADMIN_PASSWORD`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm test` | Pruebas unitarias + integración (usa la base `erp_test`) |
| `npm run lint` | Chequeo de tipos |
| `npm run build` | Build de producción |
| `npm run db:demo:borrar` | Elimina SOLO los datos demo |

## Documentación

- [Arquitectura](docs/arquitectura.md) · [Base de datos](docs/base-datos.md) · [Reglas de negocio](docs/reglas-negocio.md)
- [Despliegue y backups](docs/despliegue.md) · [Pruebas](docs/pruebas.md) · [Cambios](docs/cambios.md)
- [Feedback](docs/feedback.md) · [Horas reales](docs/horas.md)
