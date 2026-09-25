# Pruebas

## Automáticas (`npm test`)

Vitest. La base de pruebas se prepara sola (`tests/global-setup.ts`: migraciones + seed) y
**debe** llamarse con "test" en el nombre (`TEST_DATABASE_URL`, por defecto `erp_test` local).
GitHub Actions corre tipos + pruebas + build en cada push (`.github/workflows/ci.yml`).

| Archivo | Cubre |
|---|---|
| `validaciones.test.ts` | CUIT, números en formato argentino, campañas, patentes, CSV, días a vencimiento |
| `entidades.test.ts` | Coherencia de definiciones/permisos; reglas de campos, lotes, choferes, campañas; opciones inválidas; campos solo-alta |
| `flota.test.ts` | Cálculo de días parado por ventana |
| `integracion.test.ts` | Login, sesiones, bloqueo, usuario inactivo; último administrador; permisos por rol; ABM con auditoría de diferencias; duplicados; relaciones filtradas; historial de estados |

## Prueba de humo en navegador

Antes de cada entrega se recorre la app con Playwright: login (fallido y correcto), alta de
campo/lote/campaña/cliente/chofer/camión con sus validaciones, cambio de estado, patente
duplicada, alertas del dashboard, exportación CSV, alta de usuario, auditoría, y que un
usuario **Consulta** no pueda crear ni entrar a Usuarios. También se revisa la vista en celular.

## Regresión

Cada etapa nueva corre todas las pruebas anteriores antes de desplegarse. Si algo se rompe,
se restaura primero la funcionalidad afectada.
