# Rentabilidad de flota (FB-161, v0.48.0)

Estado de resultados operativo de la flota propia, por equipo y por viaje. Menú **Costos → Rentabilidad de flota**
(permiso `rentabilidad_flota.ver`; exportar: `.exportar`; cerrar meses y ajustes: `.configurar`).

## Qué reutiliza (no duplica datos)

Cada importe se toma **una sola vez** del módulo que lo registra; el módulo no copia ni vuelve a cargar movimientos:

| Origen | Qué aporta |
|---|---|
| Viajes | Fletes (ida) y retornos (viaje con «viaje de ida»), comisión del chofer, gastos del viaje (peaje, viático, carga y descarga, reparación, otro), km |
| Combustible (Flota) | Cargas reales; las imputadas a un viaje quedan con ese viaje (las de labores agrícolas no entran) |
| Mantenimiento y cubiertas (Flota) | Costo de cada mantenimiento; compra de la cubierta al instalarla, reparaciones y recapados |
| Gastos de flota | Gastos directos de un equipo, clasificados por su categoría |
| Choferes | Sueldo fijo (repartido según sus viajes del mes; sin viajes, a su tractor habitual) y ajustes imputados a liquidación o gastos de viaje |
| Resultado de camiones | Amortización manual y service/cubiertas estimados por km (FB-155) |
| Km por mes / odómetro | Km de cada equipo en el mes |
| Historial de estados | Días parados por motivo |

Las cuentas corrientes, pagos y cobranzas **no** son ingreso ni costo (son deuda y dinero): el resultado es **devengado**, no percibido.

## Fórmulas

- **EBIT = A − B − C − D** (sin EBITDA ni resultados financieros).
  - A. Ingresos: fletes + retornos + servicios adicionales + otros ingresos.
  - B. Variables: combustible, peajes, viáticos, comisiones, carga y descarga, gastos de retorno («otro» en un viaje de retorno), reparaciones en viaje, otros.
  - C. Fijos: seguros, patentes e impuestos, revisión técnica, mantenimiento, cubiertas, sueldos y cargas fijas (sueldo fijo + leyes sociales), otros.
  - D. Depreciación.
- **Devengado**: un viaje entra en el mes de su fecha cuando está **finalizado** (o ya facturado o liquidado). Los viajes a la propia empresa o marcados «movimiento interno» no son ingreso (sus costos sí).
- **Depreciación lineal** = (valor de adquisición − valor residual) ÷ vida útil en meses, desde el mes de incorporación (completo) hasta terminar la vida útil o el mes de la baja. El último mes ajusta los centavos para cerrar exacto. Acumulada = cuota × meses; valor neto = adquisición − acumulada. Si el equipo no tiene estos datos, se usa la amortización manual (nunca las dos).
- **Gasto compartido**: total × peso del equipo ÷ suma de pesos. Pesos: km del mes, viajes del mes, días con viaje, valor asegurado, partes iguales o % manual (suma 100). Si ningún equipo tiene base, partes iguales (se avisa). Suma exacta al centavo.
- **Conjunto tractor + acoplado**: lo de un viaje va al conjunto con que se hizo; lo del equipo que no es de un viaje (fijos, depreciación, combustible sin viaje…) se reparte entre sus conjuntos del mes por **días de asociación** (historial tractor + acoplado); si no hay historial, por viajes juntos; sin nada, queda en el equipo solo.
- **Acoplado**: por defecto es un centro de costo (sus gastos, mantenimiento, depreciación). El parámetro «% del flete que gana el acoplado» le asigna una parte del ingreso de cada viaje (el conjunto y la flota no cambian).
- **Por viaje** (circuito ida + retorno): resultado = ingresos − (combustible + peajes + viáticos + comisión + otros directos). Combustible: el imputado al viaje; si no hay, $/km del tractor en el mes (cargas sin viaje ÷ máx(km del mes, km de sus viajes)) × km del viaje. **Regreso vacío** sin km cargados: se toman los km de la ida. Retorno **parcial**: el viaje de retorno tiene km vacíos.
  Aviso «El regreso vacío vuelve no rentable el viaje»: sin el combustible del regreso daba ≥ 0 y con él da < 0.
- **Indicadores**: ingreso/costo/resultado por km (÷ km del período), rentabilidad = EBIT ÷ ingresos, % km cargados = km cargados de viajes ÷ km, L/100 km = litros ÷ km × 100, mantenimiento/km = (mantenimiento + cubiertas) ÷ km. Días: disponibles = días del período − parados; trabajando = días con viaje; falta de asignación = disponibles − trabajando.
- **Generales de flota**: gastos cargados como «general» y sueldos/ajustes de choferes sin viajes ni tractor habitual. Se muestran aparte («Resultado de la flota después de generales») y nunca se reparten.

## Cierres

Cerrar un mes guarda la foto de todos sus importes (con origen). El reporte usa la foto aunque después cambien los
movimientos. «Datos y cierres» muestra las diferencias (por equipo y línea) y las registra como **ajustes** del mes
cerrado. También hay ajustes manuales. Reabrir anula los ajustes y vuelve al cálculo en vivo; todo queda en la auditoría.

## Base de datos (migración `20261108000000_fb161_rentabilidad_flota`, aditiva)

- `equipos`: `fecha_incorporacion`, `valor_adquisicion`, `valor_residual`, `vida_util_meses`, `metodo_depreciacion` (LINEAL), `valor_asegurado`, `fecha_baja`, `motivo_baja` (todas opcionales).
- `estados_equipo.motivo_parada`; estados nuevos (seed) «Esperando carga» y «Documentación».
- Tablas nuevas: `asignaciones_equipo` (historial tractor + acoplado, inicializado con los equipos activos), `gastos_compartidos_flota` + `gastos_compartidos_equipos`, `ingresos_flota`, `cierres_rentabilidad`, `ajustes_rentabilidad`.
- Parámetro `RENTAB_PORC_INGRESO_ACOPLADO` (0). Permisos `rentabilidad_flota.*`.

## Datos a cargar para que el reporte sea completo

1. **Depreciación**: en la ficha de cada tractor y acoplado, fecha de incorporación, valor de adquisición, residual y vida útil (y valor asegurado si se reparte por ese criterio).
2. **Historial tractor + acoplado** hacia atrás (si un tractor cambió de acoplado antes de hoy).
3. **Finalizar los viajes** realizados (los no finalizados no se devengan; la pantalla avisa cuántos hay).
4. **Km por mes** de cada equipo (sin eso se usa el odómetro o los km de los viajes) y **km cargados / regreso vacío** en los viajes.
5. **Combustible imputado al viaje** cuando se conoce (si no, se estima).
6. Gastos compartidos y generales, e ingresos de flota (servicios adicionales).
7. Estados «Esperando carga» / «Documentación» / taller cuando el equipo está parado, para los días por motivo.

## Pruebas

`tests/rentabilidad-flota-fb161.test.ts` (datos inventados): tractor con dos acoplados en el mes, viaje con retorno
vacío, viaje con retorno cargado, equipo con depreciación, gastos compartidos (km, manual) y general, equipo sin viajes
con costos fijos, equipo dado de baja, filtro por cliente, evolución, cierre/diferencias/ajustes/reapertura e historial
tractor + acoplado.
