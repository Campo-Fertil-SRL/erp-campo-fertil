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
| `viajes-calculos.test.ts` | Resolución de tarifas (especificidad, vigencia), importes, comisión, transiciones, margen, circuito, km, recorridos excesivos |
| `viajes-integracion.test.ts` | Alta con snapshot, tarifa que cambia sin afectar viajes, importe manual, superposición de equipos, estados con sincronización del camión, finalizar, gastos anulables, retornos y alerta fuera de zona |
| `permisos-usuario.test.ts` | Permisos efectivos (rol ± excepciones), módulos/ítems, guardado de diferencias, restricciones |
| `agro-calculos.test.ts` | Prorrateo exacto por ha/producción/%/manual, rendimiento, costo promedio, escalas, resultado de siembra |
| `agro-integracion.test.ts` | Siembras y cosechas, stock y labores con consumo/devolución, gastos prorrateados, resultado completo con transporte propio y contratado, comisiones con snapshot |
| `liquidaciones.test.ts` | Regla más específica, cálculo por base, snapshot de la regla, total con viáticos/adicionales/descuentos/adelantos, no liquidar dos veces, estados, anulación que libera, PDF |
| `integracion.test.ts` | Login, sesiones, bloqueo, usuario inactivo; último administrador; permisos por rol; ABM con auditoría de diferencias; duplicados; relaciones filtradas; historial de estados |

## Prueba de humo en navegador

Antes de cada entrega se recorre la app con Playwright: login (fallido y correcto), alta de
campo/lote/campaña/cliente/chofer/camión con sus validaciones, cambio de estado, patente
duplicada, alertas del dashboard, exportación CSV, alta de usuario, auditoría, y que un
usuario **Consulta** no pueda crear ni entrar a Usuarios. Etapa 2: cotización en vivo, ciclo completo de un viaje con gastos y margen, retornos, exportación y app del chofer en celular (y que el chofer no acceda al listado general ni exporte). También se prueba el entorno Docker completo con los scripts (iniciar, detener, backup, restaurar, diagnosticar, guardia de actualizar).

## Regresión

Cada etapa nueva corre todas las pruebas anteriores antes de desplegarse. Si algo se rompe,
se restaura primero la funcionalidad afectada.
