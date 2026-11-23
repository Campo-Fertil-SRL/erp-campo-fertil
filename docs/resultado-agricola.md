# Estado de resultados agrícola (FB-262, v0.63.0)

Menú **Costos → Estado de resultados agrícola** (`/resultado-agricola`). Reemplaza la pantalla por campo de FB-084
(el detalle por campo `/resultado-agricola/[campoId]` sigue funcionando, con la nueva estructura A / B / C).

## Qué reutiliza y qué es nuevo

| Reutilizado | Nuevo |
|---|---|
| Motor por campo y campaña de FB-084 (`lib/agro/estadoResultados.ts`): labores, insumos, combustible, gastos agrícolas repartidos, comisiones de ingenieros, arrendamiento (FB-080/178), servicios de planta (FB-165) | Clasificación en **A. Ingresos / B. Costos directos / C. Costos indirectos**, líneas nuevas (labor de siembra, labor de cosecha, fletes de cosecha, gastos del comprador, seguros, impuestos, administración, mantenimiento, otros ingresos) |
| Valorización de cosechas con contratos (FB-232/250) | `asignacionCosechas()` en `lib/planta/contratos.ts`: el mismo reparto de cada cosecha entre contratos lo usan la valorización y el estado de resultados |
| Liquidaciones del comprador (FB-261) | Se imputan como costo directo a las cosechas que entregaron a ese contrato |
| Viajes de mercadería propia (cosecha / campo) | Flete de cosecha: camión propio **a la tarifa del viaje** (compensa el ingreso «Movimiento interno» de la flota), de tercero lo pagado al fletero + gastos del viaje |
| Gastos de la campaña (`gastos_agro_ciclo`) | Criterio de reparto por gasto, cierre de campañas, `lib/agro/resultadoAgricola.ts` (agrupación, producción, comercialización, indicadores), filtros, gráficos, exportación |

**Tablas / migración** `20261124000000_fb262_resultado_agricola` (aditiva, no borra nada):
- `gastos_agro_ciclo.criterio` (por defecto `HA_SEMBRADAS`, así los gastos ya cargados siguen igual) y `reparto_manual` (JSON con el % de cada campo).
- `cierres_agricolas` (una fila por campaña cerrada: resumen guardado, quién, cuándo, reapertura con motivo).
- Permiso nuevo `resultado_agricola.configurar` (cerrar y reabrir campañas). Ver: `campos.ver`; exportar: `campos.exportar`.

## Cómo se calcula

**A. Ingresos** = valor de la producción + otros ingresos de la campaña.
- Cada cosecha se reparte (de la más vieja a la más nueva) entre los contratos de su cereal: primero lo **fijado** de todos los contratos (a su precio), después lo **a fijar**, y lo que sobra queda **sin contrato**. Lo a fijar y sin contrato se valúa a la **cotización del día de la cosecha** (pizarra o precio manual del cereal). Las cosechas con precio cargado a mano usan ese precio.
- Otros ingresos: rubros «Ingreso: servicios / cobro de seguros / compensaciones» de los gastos de la campaña.

**B. Costos directos** (de un cultivo y lote): insumos de las labores por categoría del artículo; labores (importe cargado o ha × precio por ha vigente); combustible de las labores; gastos agrícolas repartidos a las siembras; comisión de ingenieros; fletes de cosecha; servicios de planta; gastos del comprador (cada gasto de una liquidación se reparte entre las cosechas según las t que cada una entregó a ese contrato).

**C. Costos indirectos**: arrendamiento (la parte agrícola; lo de cada lote al lote, las ha sin usar al campo) y gastos de la campaña (personal, luz, internet, impuestos, seguros generales, administración, mantenimiento, combustibles varios, otros).

**Resultado operativo = A − B − C** (sin costos financieros).

### Imputación
1. Cada movimiento queda en **un solo lugar** (campaña, campo y, si corresponde, lote / cultivo): nunca se suma dos veces.
2. Gastos de la campaña **con campo**: de ese campo. **Sin campo**: según el criterio del gasto — por ha sembradas, por ha totales del campo, por cantidad de lotes sembrados, por % manual (lo que falte para 100 % queda sin imputar) o sin repartir. Se cambia en Configuración → «Reparto» (auditado, con motivo).
3. Lo que no queda en ningún campo (sin repartir, % manual incompleto, gastos agrícolas sin repartir a siembras, gastos del comprador de contratos sin cosechas) se ve en la pestaña **Sin imputar** y cuenta en el resultado de la empresa.
4. Para ver por cultivo o por lote, lo que es del campo entero se reparte entre sus cultivos por ha sembradas. En Movimientos cada parte muestra el **importe original** y **cómo se repartió**; los centavos de redondeo van a la última parte (la suma da exacto).
5. Fechas: se usa la fecha del movimiento (devengado). Los pagos (ej. del arrendamiento) no cambian el resultado.
6. **Cierre**: al cerrar una campaña se guarda su resultado por línea. Si después cambia algo, aparece arriba como «ajustes posteriores al cierre» con la diferencia por línea. Cerrada, no se cargan ni anulan gastos de la campaña ni se cambia su reparto; reabrir pide motivo. Todo queda en Auditoría.

### Producción y comercialización
- **Producción**: toneladas y valor de cada cosecha, partida en: vendido con precio fijado, en contrato a fijar, sin vender (sin contrato), precio a mano, sin valorizar; con el precio y de dónde sale (contrato N° o cotización del día).
- **Comercialización** (por cultivo): t vendidas, precio ponderado, ingresos por ventas, diferencia contra la cotización del día de cosecha, gastos del comprador, fletes, acondicionamiento, neto, t pendientes y su valor a cotización. Es un análisis aparte: el ingreso ya está una sola vez en el estado de resultados.

### Indicadores
Ingreso, costo y resultado por ha (ha sembradas) · rendimiento (t/ha) · costo por t · precio promedio de la producción y de venta · margen (resultado / ingresos) · punto de equilibrio (rinde = costo por ha / precio promedio; precio = costos / t producidas) · t vendidas y pendientes. Si falta un dato (sin ha, sin cosecha, sin ventas, sin dólar) se muestra **«no disponible»**.

## Cómo usarlo
- **Filtros**: campañas (se pueden tildar varias para comparar), campo, cultivo, lote, tipo de gasto (un grupo o una línea), estado de comercialización, moneda ($ o US$, cada movimiento con el dólar de su fecha), razón social.
- **Pestañas**: Consolidado (empresa) · Por campo · Por campaña · Por cultivo · Por lote · Producción · Comercialización · Sin imputar · Configuración y cierre. Cada importe se abre en sus **movimientos**, con enlace al origen (labor, siembra, viaje, contrato, ingreso a planta…).
- **Gráficos**: composición de costos y producción vs. comercializada (consolidado); evolución del resultado, ingreso y costo por ha, rendimiento (por campaña); rentabilidad, costo por ha y rendimiento (por campo y por cultivo).
- **Exportar**: botones Excel y PDF con la vista y los filtros elegidos.

## Datos que conviene cargar
- Cotización del dólar y del cereal (pizarra o precio manual) en las fechas de cosecha: sin eso, la cosecha queda «sin valorizar» y los importes en US$ «no disponible».
- Contratos de venta con sus fijaciones (para separar lo vendido de lo pendiente) y las liquidaciones del comprador.
- Tarifa en los viajes de mercadería propia (si no, el flete queda en 0 y aparece en «Datos que faltan»).
- Precio por ha de las labores sin importe; criterio de reparto de los gastos de la campaña sin campo.
- Ingresos que no son de granos (servicios, seguros, compensaciones) como rubros de ingreso en los gastos de la campaña.

## Pruebas
`tests/resultado-agricola-fb262.test.ts`: los 14 casos pedidos (un cultivo; varios cultivos; varios lotes; costo directo a un lote; costo compartido con los 5 criterios; arrendamiento repartido; producción sin ventas; parcial y totalmente vendido; ventas en distintas fechas y precios; pagado en otro período; campo sin producción con costos; dos campañas comparadas; varios campos sin duplicar fletes, gastos del comprador ni gastos compartidos) más el cierre y la reapertura. Cada caso tiene el cálculo de referencia a mano en el código. Total del proyecto: 379 pruebas.
