# Base de datos

PostgreSQL + Prisma 7. Esquema: `prisma/schema.prisma`. Migraciones: `prisma/migrations/`.

## Convenciones

- Tablas en `snake_case` plural; importes `Decimal(14,2)`, superficies `Decimal(12,2)`, porcentajes `Decimal(5,2)`.
- Fechas de calendario como `DATE`; eventos como `timestamp`.
- **Nunca se borra información**: todas las entidades tienen `activo` (baja lógica). Las operaciones económicas futuras usarán estados de anulación.
- `es_demo = true` identifica datos ficticios; `npm run db:demo:borrar` los elimina.
- Migraciones solo **aditivas** salvo decisión explícita; en despliegue se usa `prisma migrate deploy` (nunca `reset`).

## Etapa 1 — tablas

| Tabla | Descripción |
|---|---|
| `usuarios`, `roles`, `permisos`, `roles_permisos` | Seguridad. Permiso = `modulo.accion`. |
| `sesiones` | Sesiones activas (hash del token, vencimiento, IP, user-agent). |
| `auditoria` | Usuario, fecha, operación, módulo, registro, antes/después (JSON, solo campos cambiados). |
| `clientes`, `proveedores` | Maestros comerciales. CUIT único y validado. |
| `campos` | Superficie total/productiva, tenencia, contrato, alquiler. |
| `lotes` | Pertenecen a un campo; nombre único dentro del campo. |
| `campanias` | Ej. 2026/2027, estado Planificada / En curso / Cerrada. |
| `tipos_equipo` | Configurable. Categoría CAMION / ACOPLADO / OTRO. |
| `estados_equipo` | Configurable. `cuenta_parado` define qué estados suman días parado. |
| `equipos` | **Modelo único y extensible** para camiones, acoplados y cualquier maquinaria. |
| `historial_estados_equipo` | Tramos desde/hasta, motivo y usuario. Nunca se edita: cada cambio cierra el tramo vigente y abre otro. |
| `choferes` | Datos, licencia, % y modalidad de liquidación, usuario opcional (app del chofer). |

## Etapa 2 — tablas

| Tabla | Descripción |
|---|---|
| `zonas` | Tipo, km máximo esperado, si requiere retorno (fuera de zona). |
| `lugares` | Orígenes y destinos (puertos, acopios, campos) con zona y km desde la base. |
| `productos_carga` | Productos transportados. |
| `tarifas` | Modalidad, valor, criterios opcionales (cliente, origen, destino, producto, zona) y vigencia. |
| `viajes` | Número, fecha, estado, cliente, recorrido, producto, t, equipo, chofer, km, **snapshot de tarifa y comisión**, importe, retorno (`viaje_ida_id` único) y km del regreso vacío. |
| `historial_estados_viaje` | Cada cambio de estado con fecha/hora, usuario y observación. |
| `gastos_viaje` | Peajes, viáticos, otros; anulables, nunca se borran. |
| `parametros` | Umbrales configurables (tolerancia de km, días parado para alertar). |

## Etapa 3 — tablas

| Tabla | Descripción |
|---|---|
| `usuarios_permisos` | Excepciones por usuario (CONCEDER / DENEGAR) sobre los permisos del rol. |
| `cultivos`, `tipos_labor`, `categorias_gasto`, `depositos` | Catálogos configurables. |
| `siembras` | Lote + campaña + cultivo, superficie, fechas, estado. |
| `articulos` | Artículos de stock (insumos ahora; repuestos, cubiertas y combustible en próximas etapas). |
| `stock_articulos` | Saldo y costo promedio por artículo y depósito. |
| `movimientos_stock` | Ingresos, consumos, devoluciones y ajustes (inmutables), con costo, lote y vencimiento. |
| `labores` | Labor por lote/siembra con equipo, contratista, ha, horas, costo de servicio e insumos (desde stock). |
| `cosechas` | Toneladas, humedad, destino, precio e ingreso; `viajes.cosecha_id` vincula el transporte. |
| `gastos_agricolas`, `gastos_distribucion` | Gasto y su reparto guardado entre siembras. |
| `reglas_comision_agricola`, `comisiones_agricolas` | Escalas por rendimiento y comisiones con snapshot. |
| `viajes` (+) | `tipo_transporte` (propio/contratado), `transportista_id`, `cosecha_id`. |

## Etapa 4 — tablas

| Tabla | Descripción |
|---|---|
| `reglas_comision_chofer` | Base (facturación/t/km/viaje), valor, criterios opcionales y vigencia. |
| `viajes` (+) | `comision_regla_id`, `comision_base`, `comision_valor` (snapshot) y `liquidacion_id`. |
| `liquidaciones` | Chofer, período, estado y totales guardados. |
| `liquidacion_items` | Renglones (viajes, viáticos, adicionales, descuentos, adelantos) con valores congelados. |
| `historial_liquidaciones` | Cambios de estado con usuario y observación. |
| `adelantos_chofer` | Adelantos; `liquidacion_id` indica en qué liquidación se descontó. |

## Ajustes FB-008 (migración `20260926013500_ajustes_fb008`, solo agrega columnas y tablas)

| Tabla | Cambio |
|---|---|
| `unidades` (nueva) | Equipo completo: nombre, tractor (`camion_id`), acoplado (`acoplado_id`), chofer habitual. |
| `viajes` (+) | `unidad_id`; `toneladas_destino` (las de origen siguen en `toneladas`); tarifa del fletero (`fletero_modalidad`, `fletero_valor`, `fletero_importe`); `mercaderia_propia` y `campo_id`. La tarifa cliente usa `tarifa_modalidad`/`tarifa_valor`/`importe` y la del chofer `comision_base`/`comision_valor`/`comision_importe`. Las columnas de km y `tarifa_id` quedan para los viajes viejos. |
| `campanias` (+) | `ciclo` y `cultivo_id` (campañas por producto). Las campañas existentes quedaron con `ciclo` = su nombre. |
| `choferes` (+) | `sueldo_fijo`. |
| `liquidaciones` (+) | `sueldo`; renglón nuevo de tipo `SUELDO`. |
| `lugares` | `zona_id` pasa a ser opcional. Se precargan ciudades y puertos cerealeros. |
| `tarifas` | Sin uso desde FB-008 (se conserva con sus datos). |

Datos: en los viajes con flete contratado cargados antes, el importe (lo pagado al tercero) pasó a
`fletero_importe` y la facturación al cliente quedó en 0 hasta cargarla.

## Modelo completo planificado (próximas etapas)

```
CAMPAÑA ─┬─ LOTE_CAMPAÑA (lote + cultivo + superficie sembrada)  [E3]
         ├─ LABOR ── consumos de INSUMO (desde STOCK) ── costo   [E3/E6]
         ├─ GASTO (directo / prorrateable por ha, producción, %)  [E3/E8]
         └─ COSECHA ── VIAJE(s)                                   [E3/E2]
VIAJE ── equipo (tractor + acoplado), chofer o fletero, cliente, t origen/destino, tarifas cliente/fletero/chofer (en el viaje), gastos, retorno ↔ viaje  [E2 + FB-008]
LIQUIDACIÓN ── viajes + regla de comisión (snapshot) + adelantos/descuentos  [E4]
EQUIPO ── combustible, mantenimiento (repuestos desde stock), cubiertas (unidad individual), documentos/vencimientos  [E5]
COMPRA: solicitud → OC → recepción (mueve stock) → factura proveedor → CC proveedor → pago  [E6/E7]
FACTURA cliente ← viajes / cosecha → CC cliente ← cobranza → caja/banco  [E7]
CENTRO DE COSTO en todo gasto; RENTABILIDAD calculada por composición (drill-down)  [E8]
```

Principio: **una operación económica se registra una sola vez** y sus consecuencias
(stock, cuenta corriente, caja, costo del equipo/lote/viaje) se generan automáticamente.
Los valores que dependen de reglas variables (tarifas, comisiones, precios, costos de insumos)
se guardan como **snapshot** en la operación para que los históricos no cambien.

## Etapa 5 — Flota (migración `20260926011643_etapa5_flota`, aditiva)

| Tabla | Descripción |
|---|---|
| `cargas_combustible` | Fecha, equipo, chofer, proveedor, viaje o labor imputados, litros, precio, importe, odómetro/horómetro, tanque lleno, anulación. |
| `mantenimientos` | Preventivo/correctivo, servicio, km/horas, taller, mano de obra, costo de repuestos (desde `movimientos_stock.mantenimiento_id`), próximo por fecha/km/horas. |
| `cubiertas`, `instalaciones_cubiertas`, `eventos_cubiertas` | Cada cubierta con código, estado, km y costo acumulados; historial de instalaciones (equipo, posición, km) y eventos. |
| `tipos_documento`, `documentos` | Documentos con vencimiento de vehículos, choferes o la empresa. |
| `gastos_flota` | Seguros, patentes, VTV, lavados, multas y otros por equipo. |

Repuestos: `articulos` con `tipo = REPUESTO` (mismo stock que los insumos).

## FB-011 (migración `20260926121800_toneladas_4_decimales_y_revisar`, aditiva)
- `viajes.toneladas` y `toneladas_destino`: DECIMAL(12,4); `liquidaciones.toneladas` y `liquidacion_items.toneladas`: DECIMAL(14,4).
- `clientes.revisar`, `lugares.revisar`, `productos_carga.revisar`: alta rápida desde un viaje, pendiente de completar.

## Etapa 6 — Compras y stock (migración `20260926133000_etapa6_compras`, aditiva)
- `ordenes_compra`: número automático, fecha, estado, proveedor (opcional hasta emitir), depósito de destino, centro de costo, equipo/campo opcional, entrega prevista, condición de pago, subtotal/IVA/total, quién la creó y la aprobó.
- `items_orden_compra`: artículo, cantidad, precio unitario neto (snapshot), alícuota de IVA, subtotal y cantidad recibida.
- `recepciones` y `recepciones_items`: cada entrega (fecha, depósito, remito) con la cantidad y el costo de cada ítem.
- `historial_ordenes_compra`: cada cambio de estado con usuario y observación.
- Columnas nuevas (nulas): `articulos.medida`; `movimientos_stock.recepcion_id` y `transferencia_id`; `cubiertas.articulo_id` y `recepcion_id`.
- No borra ni modifica datos existentes.

## Etapa 7 — Finanzas (migración `20260926140500_etapa7_finanzas`, aditiva)
- `cuentas_tesoreria` (caja, banco, otra; saldo inicial) y `movimientos_tesoreria` (con signo; vínculo a cobranza, pago o transferencia; anulables).
- `comprobantes_clientes` + `comprobantes_clientes_items` (factura/ND/NC, letra, punto de venta, número único, totales, comprobante asociado, preparado para CAE de ARCA).
- `cobranzas` + `cobranzas_medios` + `imputaciones_cobranzas`.
- `comprobantes_proveedores` (único por proveedor + tipo + letra + punto de venta + número; orden de compra opcional).
- `pagos` + `pagos_medios` + `imputaciones_pagos`.
- Columna nueva (nula): `viajes.factura_id`.
- No borra ni modifica datos existentes.

## Etapa 8 — Costos (migración `20260926150000_etapa8_costos`, aditiva)
- Tabla nueva `centros_costo` (código único, nombre, área); el seed crea Transporte, Flota, Agricultura y Administración.
- `comprobantes_proveedores.es_gasto` (por defecto falso).
- `movimientos_tesoreria.centro_costo` y `movimientos_tesoreria.liquidacion_id` (pago de liquidaciones).
- No borra ni modifica datos existentes.
