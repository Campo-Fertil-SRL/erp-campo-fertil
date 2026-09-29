# ERP Agro-Transporte

ERP web integral para una empresa que combina **producción agrícola**, **transporte de cargas**
con flota propia y **administración**. Toda la información está relacionada para obtener
trazabilidad y rentabilidad real por campo, lote, campaña, camión, chofer y viaje.

Versión actual: ver `package.json` (se muestra en la app como `ERP vX.Y.Z · Etapa N · Entorno`).

## Estado

| Etapa | Contenido | Estado |
|---|---|---|
| 0 | Análisis, arquitectura, modelo de datos | ✅ |
| 1 | Base operativa: auth, usuarios, roles/permisos, clientes, proveedores, campos, lotes, campañas, camiones, acoplados, otros equipos, choferes, auditoría, dashboard | ✅ v0.1.1 (entorno local Docker) |
| 2 | Viajes, estados, tarifas, km, zonas, retornos, app del chofer | ✅ v0.2.0 |
| 3 | Agricultura: siembras, insumos y stock, labores, cosechas, gastos prorrateados, rendimientos, comisiones + permisos por usuario | ✅ v0.3.0 |
| 4 | Liquidación de choferes: reglas de comisión, liquidaciones, adelantos, PDF | ✅ v0.4.0 |
| — | Cambios pedidos FB-008 (viajes con equipo completo y tarifas en el viaje, campos con lotes y cultivos, campañas por producto, flota en una pantalla, importación de maestros) + marca Campo Fértil | ✅ v0.4.2 |
| 5 | Flota: combustible, mantenimiento, cubiertas, documentación, vencimientos y costos por equipo | ✅ v0.5.0 |
| 6 | Compras y stock: órdenes de compra con aprobación y PDF, recepción parcial, cubiertas compradas individualizadas, depósitos, transferencias, bajas, qué comprar | ✅ v0.6.0 |
| 7 | Finanzas: facturación (también desde viajes), cobranzas y pagos con imputación parcial, facturas de proveedores, cuentas corrientes, caja y bancos | ✅ v0.7.0 |
| 8 | Costos y rentabilidad: por camión, chofer, cliente, circuito y viaje; estado de resultados sin duplicaciones; maquinaria en el costo agrícola; centros de costo | ✅ v0.8.0 |
| 9 | Dashboard ejecutivo con gráficos, centro de alertas y reportes con filtros y descarga CSV/PDF | ✅ v0.9.0 |
| 10 | Optimización: backups automáticos diarios (con copia a OneDrive/Drive y restauración verificada), seguridad reforzada, Mi cuenta, auditoría con filtros y exportación, índices de base, celular | ✅ v0.10.0 |

## Uso (Windows)

1. Descargar el proyecto (GitHub → Code → Download ZIP) y descomprimirlo, o clonarlo con Git.
2. Doble clic en **`INICIAR ERP.bat`**. La primera vez instala lo necesario (Git y Docker Desktop),
   crea la configuración con contraseñas aleatorias y abre el ERP en el navegador.
3. Menú completo: **`ERP.bat`** (iniciar, detener, actualizar, backup, restaurar, diagnosticar, y backup/restauración de las pruebas online).

## Entornos

- **LOCAL** (Docker + PostgreSQL): desarrollo y respaldo de portabilidad.
- **PRUEBAS ONLINE** (Netlify + Neon, `*.netlify.app`, datos demo): para probar desde cualquier lugar.
- **Producción futura**: VPS con Docker (Hostinger u otro), sin reescribir nada.

Una sola base de código; cambian solo las variables de entorno. Detalle en [docs/despliegue.md](docs/despliegue.md)
y consumo de Netlify en [docs/netlify-consumo.md](docs/netlify-consumo.md).

## Desarrollo sin Docker (programadores)

Node 22+ y PostgreSQL 16+: `cp .env.example .env` (completar `DATABASE_URL`), `npm install`,
`npx prisma migrate deploy`, `npm run db:seed`, `npm run dev`. Pruebas: `npm test` (base `erp_test`).

## Documentación

- [Arquitectura](docs/arquitectura.md) · [Base de datos](docs/base-datos.md) · [Reglas de negocio](docs/reglas-negocio.md)
- [Despliegue y backups](docs/despliegue.md) · [Pruebas](docs/pruebas.md) · [Cambios](docs/cambios.md)
- [Feedback](docs/feedback.md) · [Horas reales](docs/horas.md)
