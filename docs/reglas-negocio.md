# Reglas de negocio

## Generales
1. Toda la interfaz está en español; números con formato argentino (se acepta `1.250,5` y `1250.5`).
2. Nada se elimina físicamente: baja lógica (`activo`) con auditoría. Lo inactivo no se ofrece para nuevas operaciones pero conserva su historial.
3. Toda alta, edición, baja, cambio de estado, cambio de permisos, login, bloqueo y exportación queda en **auditoría** (usuario, fecha, antes/después).
4. Validación en navegador **y** en servidor (el servidor es la única que cuenta). Opciones y relaciones se revalidan contra la base.
5. Regla de históricos: nunca recalcular silenciosamente operaciones cerradas; usar snapshots.

## Clientes y proveedores
- CUIT opcional pero, si se informa, debe ser válido (dígito verificador) y único.

## Campos y lotes
- Superficie productiva ≤ superficie total (campo) / ≤ superficie del lote.
- Campo alquilado ⇒ vencimiento de contrato obligatorio; vencimiento ≥ inicio.
- La suma de lotes activos que supere la superficie del campo se **advierte** (no bloquea).
- El nombre de un lote es único dentro de su campo.
- Alertas: contrato de alquiler vencido o por vencer en 90 días.
- **FB-008**: los lotes se administran dentro de la ficha del campo (misma pantalla). Un lote puede tener **varios cultivos en el mismo ciclo** (ej. 100 ha = 50 ha maíz + 50 ha soja): cada cultivo es una siembra; entre todas no pueden superar la superficie del lote en ese ciclo. Lo cosechado se registra por cultivo del lote y se muestra con su rinde (kg/ha).

## Campañas
- **Por producto** (FB-008): cada campaña tiene un ciclo `AAAA/AAAA` (años consecutivos) y, opcionalmente, un producto (cultivo). El nombre se arma solo: “Soja 2026/2027”. Sin producto es una campaña general del ciclo (las existentes quedaron así).
- En una campaña por producto solo se pueden sembrar lotes con ese cultivo. Desde Campañas se crean de una vez las campañas de varios productos para un ciclo.
- Fecha fin ≥ inicio.

## Flota
- Camiones, acoplados y otros equipos comparten el modelo `equipos`; la categoría la fija el módulo y el tipo debe pertenecer a esa categoría.
- Interno y patente únicos (patente normalizada: mayúsculas sin espacios ni guiones).
- **Tractores y acoplados (FB-010)**: obligatorios patente, marca, modelo, año y estado. Si falta el interno se numera solo (C-001 / A-001…) y se conserva al editar; si falta el tipo se usa el primero de la categoría. La **ficha incompleta** (tractor sin chofer habitual o sin km; tractor o acoplado sin equipo armado, sin seguro o sin VTV) se avisa pero nunca impide guardar ni usar el vehículo.
- Importación combinada de tractores y acoplados con la columna “Tipo de vehículo” (Tractor / Acoplado; también se reconocen camión, semirremolque, batea, tolva).
- El **estado** se elige al dar de alta y luego solo se cambia desde la ficha, con fecha y motivo: se cierra el tramo vigente y se abre uno nuevo. No se puede cambiar al mismo estado ni a una fecha anterior al inicio del estado vigente.
- **Días parado** = suma de tramos en estados marcados “cuenta como parado” (Parado, Mantenimiento, Fuera de servicio por defecto), recortados a la ventana consultada.
- **Equipos (FB-008)**: un equipo es un tractor + su acoplado (+ chofer habitual) y se asigna entero al viaje. Un tractor o un acoplado forma parte de un solo equipo activo. Si cambian, se edita el equipo (queda auditado): los viajes ya cargados conservan el tractor y acoplado con que se hicieron.
- Flota (FB-012): solapas Equipos, Tractores y acoplados (un solo listado) y Maquinaria; debajo Combustible, Mantenimiento, Cubiertas, Vencimientos y Gastos. Choferes es un ítem propio del menú. La documentación se carga en la ficha de cada vehículo o máquina (varios documentos por equipo).

## Choferes
- DNI de 7 u 8 dígitos, único. CUIL validado. % de comisión 0–100. Sin sección de contacto (FB-008).
- Modalidades de liquidación: comisión (% de la facturación, por tonelada o por viaje), **sueldo fijo** o **sueldo fijo + comisión**; las dos últimas exigen el sueldo mensual.
- Alertas de licencia: vencida, ≤7, ≤15, ≤30 días.

## Usuarios y permisos
- Roles base: Administrador, Administración, Campo, Logística, Mantenimiento, Chofer, Consulta (+ roles nuevos desde la app).
- Acciones: ver, crear, editar, eliminar/anular, aprobar, liquidar, configurar, exportar.
- El seed solo asigna permisos iniciales al **crear** un rol: los cambios hechos desde la app nunca se pisan.
- No se puede desactivar el propio usuario ni cambiar el propio rol; siempre queda un Administrador activo.

## Transporte (Etapa 2, ajustado por FB-008)
- **Número de viaje** automático (V-00001…), nunca se reutiliza.
- **Asignación**: equipo propio (un **equipo** = tractor + acoplado, más el chofer, que se propone desde el equipo y se puede cambiar) o **equipo de tercero** (fletero). Con equipo y chofer el viaje nace “Asignado”. Un equipo, tractor, acoplado o chofer no puede estar en dos viajes en curso. El chofer debe estar Activo.
- **Estados**: Pendiente → Asignado → Cargando → En viaje → En destino → Descargando → Retornando → Finalizado; Cancelado desde cualquiera no cerrado. Solo hacia adelante (se pueden saltear pasos). Cada cambio queda en el historial y sincroniza el estado del tractor y del acoplado (Finalizado/Cancelado ⇒ Disponible).
- **Toneladas**: se cargan las de origen y las de destino; se muestra la **diferencia** (destino − origen, en t y %). Finalizar exige las de origen. Un viaje Finalizado o Cancelado queda **congelado**.
- **Sin kilómetros** (FB-008): los viajes ya no piden ni calculan km. Los datos de km de viajes anteriores se conservan en la base, pero no se muestran.
- **Tarifas dentro de cada viaje** (FB-008, ya no hay tabla de tarifas): tarifa **cliente** (lo que se factura), tarifa **fletero** (equipo de tercero: lo que se le paga) y tarifa **chofer** (equipo propio: lo que cobra el chofer). Cliente y fletero: $ por tonelada o $ por viaje; chofer: $ por tonelada, % de la facturación o $ por viaje. Las tarifas por tonelada se aplican sobre las **toneladas de destino** (si todavía no están, las de origen). Quedan guardadas en el viaje.
- **Sugerencias**: al cargar un viaje se proponen las tarifas del último viaje con el mismo cliente, origen y destino; la del chofer, la de su último viaje en ese recorrido o su regla de comisión / % de la ficha. Siempre se pueden cambiar.
- **Mercadería propia**: se tilda y se indica el **campo** de donde sale (obligatorio) y, opcionalmente, la cosecha; así el costo del flete va al resultado agrícola.
- **Margen del viaje** = facturación al cliente − fletero − chofer − peajes − viáticos − otros − combustible cargado al viaje. Gastos anulados no cuentan; un viaje cancelado no factura.
- **Retornos** (FB-008): el retorno es **un viaje más** (con su cliente, carga y tarifas) vinculado al viaje de origen; se carga desde la ficha del viaje. Destinos en zonas que requieren retorno dejan la ida con retorno pendiente → alerta hasta cargar la vuelta o marcar “vuelve sin carga”. Una ida admite una sola vuelta; cancelar la vuelta deja la ida pendiente otra vez.
- **Buscador y altas rápidas (FB-011)**: todos los campos de selección del viaje se buscan escribiendo. Cliente, producto y origen/destino que no existan se pueden crear desde el viaje (solo con el nombre; si ya existe uno igual se usa ese). Quedan marcados “revisar” y su maestro los muestra como ficha incompleta hasta que alguien guarda la ficha. También se ven incompletos los clientes sin CUIT, condición fiscal o localidad y los lugares sin provincia (nunca se bloquea su uso).
- **Equipo ↔ chofer**: al elegir un equipo se propone su chofer (el del equipo o el habitual del tractor); al elegir un chofer sin equipo elegido se propone el suyo.
- **Toneladas**: se cargan con hasta 4 decimales y se muestran con 2; la diferencia destino − origen se muestra solo en toneladas.
- **Orígenes y destinos**: vienen precargadas las principales ciudades y puertos cerealeros del país (se pueden desactivar o agregar otros); la zona es opcional.
- **App del chofer**: ve solo sus viajes (en curso y finalizados de la última semana), puede avanzar estados (cargando toneladas de origen y destino) y cargar peajes/viáticos de SUS viajes; no ve importes de facturación ni el listado general.

## Importación de maestros (FB-008)
- Todos los maestros tienen **Importar**: plantilla descargable (CSV que abre Excel), archivo Excel (.xlsx) o CSV de hasta 2000 filas y 5 MB.
- Las columnas se reconocen por su título; opciones y registros relacionados se escriben con el nombre que tienen en el sistema; fechas dd/mm/aaaa.
- Vista previa con los errores de cada fila (formato, opciones, relaciones, repetidos en el archivo). Las filas con error no se importan; las correctas se pueden excluir una por una.
- Al confirmar se **vuelve a validar todo en el servidor** y cada alta usa el mismo servicio que el alta manual (misma auditoría). Lo que falle en ese momento (por ejemplo, un duplicado con la base) se informa por fila.

## Permisos por usuario (FB-007)
- Permisos efectivos = los del rol + los **agregados** al usuario − los **quitados** al usuario. Solo se guardan las diferencias con el rol.
- Se organizan por **módulo** (Agricultura, Transporte, Flota, Stock, Comercial, Administración) → **ítem** (pantalla) → **acción**.
- Un Administrador no admite excepciones (siempre todo). Nadie puede modificar sus propios permisos. Cada cambio queda auditado.

## Agricultura (Etapa 3)
- **Siembra** = lote + campaña + cultivo (única por combinación). Superficie sembrada ≤ superficie del lote; hectáreas cosechadas ≤ sembradas. Es la unidad de costo y rendimiento.
- **Stock**: saldo por artículo y depósito; solo cambia por movimientos (ingreso, consumo, devolución, ajuste) que nunca se editan. Costo **promedio ponderado** al ingresar. No se permite consumir más de lo que hay.
- **Labores**: los insumos se descuentan del stock al costo promedio vigente (queda congelado en el movimiento) — **no se vuelve a cargar el costo**. Costo de la labor = insumos + servicio. Anular devuelve los insumos al mismo costo con que salieron.
- **Cosechas**: varias por siembra; ingreso = toneladas × precio. Rendimiento sobre hectáreas cosechadas (o sembradas si no se informaron).
- **Gastos agrícolas**: se cargan una vez y se distribuyen entre siembras de la campaña (opcionalmente de un campo) por hectáreas, producción, porcentaje (debe sumar 100 %) o importes manuales (deben sumar el total). El reparto se guarda; la suma siempre es exacta.
- **Transporte de la cosecha**: viajes vinculados a la cosecha. Propio: costo real (chofer + gastos del viaje + combustible cargado al viaje). Contratado: el flete pagado.
- **Costo real** = insumos + labores + gastos asignados (costo productivo) + transporte (costo logístico). Margen = ingreso − costo real.
- **Comisiones agrícolas**: regla con escalas por rendimiento (kg/ha, desde inclusive, hasta exclusive), base ingreso o margen (margen negativo ⇒ base 0). Se guarda rendimiento, regla (copia), base, % e importe. Recalcular anula la anterior no aprobada; una aprobada no se recalcula.

## Liquidación de choferes (Etapa 4)
- La **tarifa del chofer** se carga en cada viaje (desde FB-008) y queda guardada en él: si cambian las toneladas, el importe se recalcula con esa tarifa, nunca con reglas o fichas actuales. Las **reglas de comisión** solo sirven para proponerla (la más específica por chofer, cliente, producto y zona). Equipo de tercero: sin chofer propio.
- **Liquidación**: incluye los viajes FINALIZADOS de transporte propio del chofer en el período que no estén en otra liquidación, sus viáticos (los peajes y otros gastos no se liquidan al chofer) y los adelantos pendientes hasta el fin del período.
- **Sueldo fijo** (modalidades “sueldo fijo” y “sueldo fijo + comisión”): se suma una vez por liquidación con el importe de la ficha del chofer en ese momento (copia). Se puede liquidar un período sin viajes si el chofer tiene sueldo fijo.
- **Total** = sueldo fijo + comisión + viáticos + adicionales − descuentos − adelantos.
- Estados: Borrador ⇄ Revisada → Aprobada → Pagada. Anulada desde Borrador, Revisada o Aprobada (con motivo): libera viajes y adelantos. Solo en Borrador se agregan/quitan renglones. Pagada exige fecha de pago y no se anula.
- Un viaje o adelanto no puede estar en dos liquidaciones; un adelanto ya incluido no se anula.
- El chofer ve y descarga solo SUS liquidaciones aprobadas o pagadas.

## Flota (Etapa 5)
- **Combustible**: cada carga (fecha, vehículo o máquina, litros, precio, km del odómetro u horas, tanque lleno, estación, chofer) se registra una sola vez y alimenta el consumo del equipo, el costo del viaje o de la labor a la que se imputa y el costo del equipo. Los km no pueden ser menores a los de una carga anterior; si son mayores, actualizan los km del equipo. Las cargas no se borran: se anulan.
- **Consumo** de tanque lleno a tanque lleno (las cargas parciales suman al tramo): km/l, l/100 km y $/km. Un tramo que consume más que el promedio del equipo + `CONSUMO_DESVIO_PORC` (15 %) genera alerta.
- El chofer puede cargar combustible desde el celular, solo para el camión de un viaje suyo.
- **Mantenimiento** preventivo o correctivo: los repuestos se descuentan del stock a su costo promedio (no se cargan dos veces); costo total = mano de obra + repuestos. Anular devuelve los repuestos al stock. El próximo service se define por fecha, km u horas (lo que llegue primero) y se avisa `MANTENIMIENTO_AVISO_KM` km antes.
- **Cubiertas**: cada una con código propio (CUB-0001…). Estados: stock → instalada → retirada → reparación / recapado → stock, o baja. Una posición de un equipo admite una sola cubierta instalada. Al retirar se suman los km recorridos; el costo acumulado suma compra + reparaciones + recapados; costo por km = costo acumulado / km.
- **Documentación**: cada tipo de documento aplica a vehículo, chofer o empresa (el sistema exige el que corresponda). Para renovar se carga el nuevo; el tablero toma el más reciente de cada tipo.
- **Vencimientos**: un solo tablero con documentos, licencias, contratos de campos, services e insumos; avisos a 30, 15 y 7 días (`ALERTA_VENCIMIENTO_DIAS`). Lo vencido y urgente aparece también en el Dashboard.
- **Costo del equipo** (ficha, últimos 12 meses): combustible + mantenimiento + cubiertas instaladas + gastos de flota; costo por km según los km medidos en las cargas.

## Compras y stock (Etapa 6)
- **Circuito de la orden de compra**: Borrador → Solicitada (se envía a aprobación) → Aprobada → Emitida (enviada al proveedor, con PDF) → Parcialmente recibida → Recibida; o Cancelada. Numeración automática (OC-00001). Solo se edita en borrador: una solicitada se devuelve a borrador (con motivo) para cambiarla.
- Permisos por acción, nunca por rol: crear/enviar `compras.crear`; aprobar o devolver `compras.aprobar`; emitir y cerrar `compras.editar`; cancelar `compras.anular` (con motivo, y solo si no se recibió nada); recibir `recepciones.crear`.
- El proveedor puede faltar en una solicitud (necesidad), pero es obligatorio para emitir.
- **El stock no sube hasta confirmar la recepción.** Se puede recibir en varias entregas; nunca más de lo pendiente de cada artículo (la orden se bloquea durante la recepción para que dos recepciones simultáneas no se pasen). Una orden parcial se puede **cerrar con lo recibido** (se cancela el saldo).
- **Precios congelados**: cada ítem guarda cantidad, precio unitario neto e IVA; la recepción entra al stock a ese precio (costo promedio ponderado), aunque después se compre más caro. Subtotal por línea redondeado a centavos; IVA por alícuota (0; 10,5; 21; 27 %).
- **Cubiertas compradas**: al recibirlas se da de alta cada unidad con su código propio (CUB-0001…), costo de compra, proveedor y referencia a la orden y la recepción; no pasan por el saldo de stock (no se cuentan dos veces). Después siguen el ciclo de Cubiertas (instalación, km, recapados, costo por km).
- **Artículos**: un único catálogo (insumos agrícolas, repuestos, cubiertas, otros). Una cubierta exige medida y va siempre por unidad. El tipo de un artículo no cambia si ya tiene movimientos o compras.
- **Movimientos de stock** (inmutables): ingreso por compra (recepción) o directo (compra de mostrador / stock inicial), consumo (labores, mantenimiento), devolución, ajuste por conteo, **transferencia** entre depósitos (sale y entra al costo promedio del origen) y **baja** (rotura, vencimiento, pérdida; motivo obligatorio). Nunca stock negativo.
- **Qué comprar**: artículos con stock mínimo cuyo stock + lo ya pedido (órdenes solicitadas, aprobadas, emitidas o parciales) no llega al mínimo; la cantidad sugerida es la diferencia y se puede armar una orden con esas líneas y el último precio pagado.
- **Centro de costo** de la orden (Transporte, Flota, Agricultura, Administración; opcionalmente un equipo o un campo): queda registrado para la integración de costos (Etapa 8). El costo llega a equipos y lotes cuando el artículo se **consume** (mantenimiento, labor), no al comprarlo, para no duplicar el gasto.
- La factura del proveedor, su cuenta corriente y los pagos se registran en la Etapa 7 (Finanzas) sobre estas órdenes y recepciones.

## Finanzas (Etapa 7)
- **Comprobantes de venta**: factura, nota de débito y nota de crédito, letra A/B/C (la letra se propone por la condición fiscal del cliente: RI → A, resto → B) o X para ajustes internos sin valor fiscal. Numeración por tipo + letra + punto de venta: automática, o el número que dio ARCA. No se repite un número.
- **Facturar viajes**: solo viajes **finalizados**, con tarifa al cliente y sin facturar; cada viaje queda vinculado a su factura y **no se puede facturar dos veces**. El importe es la tarifa guardada en el viaje (sin IVA, alícuota `IVA_FLETES`, 21 %). Anular la factura libera los viajes.
- **Vencimiento** propuesto: fecha + `DIAS_VENCIMIENTO_FACTURA` (30) días. Punto de venta propuesto: `PUNTO_VENTA`.
- **Anular** un comprobante: con motivo, solo si no tiene cobranzas/pagos imputados ni notas asociadas. Un comprobante con CAE de ARCA no se anula: se emite una nota de crédito.
- **Nota de crédito asociada** a una factura: reduce su saldo pendiente y no puede superarlo. Sin asociar, queda como crédito a cuenta.
- **Cobranzas y pagos**: el importe es la suma de sus medios (efectivo, transferencia, cheque, e-cheq, tarjeta, retención, otro). Cada medio que mueve fondos exige la caja o banco y genera **automáticamente** el movimiento de tesorería (no se carga dos veces). Las **retenciones** cancelan deuda pero no entran ni salen de ninguna cuenta.
- **Imputación parcial**: a uno o varios comprobantes, nunca más que su saldo pendiente ni más que el total cobrado/pagado; lo que sobra queda **a cuenta** (anticipo) y se imputa después. Botón "Imputar automáticamente": del vencimiento más viejo al más nuevo.
- **Anular** una cobranza o un pago (ej. cheque rechazado): las facturas vuelven a quedar pendientes y sus movimientos de caja/banco se anulan (no se borran).
- **Saldo pendiente** de una factura/ND = total − cobranzas (o pagos) imputadas vigentes − notas de crédito asociadas vigentes.
- **Cuenta corriente**: SALDO ANTERIOR + DÉBITOS (facturas, ND) − CRÉDITOS (cobranzas/pagos, NC) = SALDO ACTUAL, en el período elegido, con saldo acumulado por movimiento. Deuda por antigüedad: a vencer, 1–30, 31–60, 61–90 y más de 90 días. Se calcula siempre desde los comprobantes (no hay un saldo guardado aparte que pueda desincronizarse).
- **Facturas de proveedores**: se cargan con el número del proveedor (no se admite la misma factura dos veces), opcionalmente vinculadas a una orden de compra (se proponen su neto e IVA y se advierte si lo facturado supera la orden). Generan **deuda**, no costo: el costo ya lo registran compras/stock, combustible, mantenimiento o gastos (principio de no duplicación).
- **Caja y bancos**: saldo = saldo inicial + movimientos no anulados. Movimientos automáticos (cobranzas, pagos), transferencias entre cuentas (las dos patas se anulan juntas) y gastos/ingresos directos con categoría (comisiones bancarias, impuestos, sueldos, aportes…). Los movimientos automáticos se anulan desde su cobranza o pago.
- **ARCA**: la estructura queda preparada (origen, CAE, vencimiento del CAE, interfaz del emisor), sin conexión hasta definir certificado, CUIT y punto de venta web service.

## Campos, lotes, ganado y agrónomos (FB-017)
- **Uso del lote por período (FB-019)**: un lote puede tener cultivos y ganado, y su destino cambia con el tiempo. Cada **cultivo** ocupa el lote desde la fecha de siembra (o el inicio de la campaña/ciclo: 1 de junio) hasta que lo libera: la fecha “libera el lote el” (estimada o real), o la última cosecha si está cosechada/cerrada, o el fin de la campaña/ciclo. Cada período de **ganado** va desde su fecha de inicio hasta la fecha en que libera el lote (vacía = sigue). Lo que termina un día deja libre ese mismo día.
- **En ningún momento** la suma de cultivos y ganado puede superar la superficie del lote; el control se hace al cargar o editar una siembra o un período de ganado. Si el lote no tiene superficie cargada, no se controla (queda “para completar”). Los períodos de ganado no se borran: se terminan con una fecha o se anulan (auditado).
- Al registrar una cosecha con “terminó la cosecha”, la siembra pasa a Cosechada y libera el lote desde esa fecha.
- **Importación de campos y lotes**: una fila por lote (o por cultivo del lote). El campo y el lote se separan del texto (“EL RINCON 3”) o se toman de columnas separadas. El cultivo crea la siembra en la campaña del cultivo y ciclo (columna Campaña o, si no hay, el ciclo vigente: desde junio, el que empieza ese año) con estado Sembrada. Campos, lotes, agrónomos, cultivos y campañas que no existen se crean; los existentes solo se completan en lo que está vacío (nunca se pisa un dato cargado). Con un error en cualquier fila no se guarda nada. La superficie del campo, si falta, es la suma de sus lotes.
- **Exportar / reimportar campos y lotes (FB-020)**: la exportación usa el formato de la importación. Con columna “Lote”, una fila sin lote es solo del campo (sus hectáreas son la superficie del campo si no la tenía); sin esa columna, el lote se separa del texto (“EL RINCON 3”) o queda “Único”. La superficie de un lote es la suma de las hectáreas informadas en sus filas.
- **Tenencia en la importación (FB-021)**: columna “Propio / arrendado” (Propio, Arrendado o Alquilado); si el archivo la informa distinta de la cargada, se actualiza (dato explícito del archivo) y queda auditado; entre filas del mismo campo vale la última. Un arrendado sin vencimiento del contrato queda “para completar”.
- **Ocupación de campos (FB-022)**: a una fecha, sembrado = siembras que ocupan el lote ese día; ganado = períodos de ganado vigentes; disponible = superficie − sembrado − ganado. Superficie del campo = la mayor entre la cargada y la suma de sus lotes (si no coinciden, se avisa). Los lotes sin superficie no suman.
- **Cuenta corriente de choferes (FB-030)**: saldo = liquidaciones aprobadas o pagadas + ajustes a favor − adelantos (no incluidos en liquidaciones anteriores) − ajustes en contra − órdenes de pago (y los pagos de liquidaciones pagadas antes de la cuenta corriente). Una orden de pago incluye liquidaciones aprobadas sin pagar, ajustes y adelantos pendientes del mismo chofer; el total no puede ser negativo; todo se revalida al guardar. Anular la orden devuelve las liquidaciones a Aprobada y lo demás a pendiente, y anula el movimiento de tesorería. Un ajuste o adelanto incluido en una orden de pago no se anula suelto.
- **Retorno previsto (FB-036)**: en el formulario es obligatorio indicar si el viaje tiene retorno (salvo que sea un retorno). Sí: destino obligatorio y origen por defecto el destino del viaje; queda «Retorno pendiente» hasta cargar el viaje de retorno. No: «Sin retorno». No se puede marcar «sin retorno» si ya hay un viaje de retorno vinculado.
- **Facturación en indicadores (FB-038)**: por fecha de la factura; neto sin IVA; las notas de crédito restan.
- **Cuenta corriente y liquidaciones revisadas (FB-034)**: cuentan en el saldo y se pueden pagar las liquidaciones revisadas, aprobadas (y pagadas); las de borrador no. Pagar una revisada la deja Pagada (queda anotado en su historial). Anular la orden de pago la vuelve a Aprobada.
- **Talonarios (FB-030)**: cada comprobante interno toma el próximo número de su talonario dentro de la misma transacción (fila bloqueada); nunca por debajo del mayor número ya usado. El próximo número solo puede fijarse por encima del último usado.
- **Estado del viaje (FB-031)**: se calcula al guardar: Pendiente (sin equipo completo), En viaje (equipo + chofer, o fletero), Finalizado (con toneladas de destino > 0; exige toneladas de origen). El estado de los equipos acompaña: En viaje / Disponible. Cancelar sigue siendo manual.
- **Ida y retorno (FB-039/FB-041)**: el retorno puede usar el mismo equipo y chofer que su ida aunque la ida siga en viaje (cualquier otro viaje con ese equipo o chofer sigue bloqueado). El retorno queda Pendiente hasta tener toneladas de origen > 0, En viaje con ellas y Finalizado con las de descarga; la ida, igual que cualquier viaje, se finaliza solo con su descarga. Un equipo no vuelve a Disponible mientras esté en otro viaje en curso o en un retorno que espera cargar.
- **Revisión y aprobación de liquidaciones (FB-040)**: Borrador → Revisada (permiso «Revisar») → Aprobada (permiso «Aprobar»); volver una revisada a Borrador lo puede hacer quien revisa o quien aprueba. Las revisadas cuentan en el saldo de la cuenta corriente, pero **solo las aprobadas se pagan** (reemplaza lo dicho en FB-034 sobre pagar revisadas).
- **Retorno automático (FB-047)**: con «tiene retorno: Sí» y destino del retorno, al guardar la ida se crea (una sola vez) el viaje de retorno vinculado, en Pendiente, con el mismo equipo, chofer y cliente de la ida (para completar), origen = origen del retorno o destino de la ida. Mientras siga Pendiente y sin toneladas acompaña los cambios de origen/destino del retorno. Cancelar el retorno deja la ida «Retorno anulado» (no se vuelve a crear solo; se puede cargar otro o volver a pendiente).
- **Tarifa del chofer ≤ tarifa del cliente (FB-048)**: misma modalidad → se comparan los valores; distinta → los importes con las toneladas del viaje.
- **Superficie repetida en la importación (FB-043)**: en una sola columna «Hectáreas», si todos los lotes (≥ 2) de un campo traen el mismo valor y sembrado + ganado no lo supera (o sin datos de uso, ≥ 3 lotes), es la superficie del campo. «Ha campo» explícita que difiere de la cargada antes de importar se actualiza (auditado). La corrección de lo ya importado nunca es automática: se confirma campo por campo.
- **Vistas (FB-046)**: son de cada usuario; compartir requiere configuracion.configurar; la preferida se abre al entrar sin filtros. Sin vista elegida, el navegador recuerda las columnas.
- **Mercadería propia (FB-052)**: se indica el lote (el campo sale de él); la cosecha, si se indica, tiene que ser de ese lote; se propone la de la siembra no cerrada más reciente.
- **Propia empresa (FB-053)**: cliente con «interno»: sus viajes nunca se facturan (validado también al emitir), no cuentan como pendientes de facturar ni como ingreso de fletes; el costo de camión y chofer queda en Transporte como movimiento interno.
- **Comisión del chofer (FB-029, FB-033)**: en el viaje se carga la tarifa del chofer como monto ($/t sobre las toneladas de destino —u origen mientras no haya— o $/viaje). En la liquidación: comisión = monto del chofer × % de comisión de su ficha (sin % o sueldo fijo = 0). El viaje guarda una comisión estimada que la liquidación reemplaza por la definitiva. Viajes anteriores a FB-033 conservan su cálculo. Las reglas de comisión de choferes no se aplican.
- **Actualizar montos (FB-028)**: solo en liquidaciones en Borrador. Suma pendientes del período, recalcula cada viaje con el % actual de la ficha (si no hay %, conserva el del viaje), actualiza la facturación neta del viaje salvo que esté facturado o cargada a mano, y el sueldo fijo. Viajes por km (legado) no se tocan.
- **IVA (FB-028)**: tarifas y facturación del viaje son netas. Total con IVA = neto × (1 + IVA de fletes). Fletero monotributista, exento o no responsable: sin IVA.
- **CTG / N° de remito (FB-026)**: texto libre opcional de hasta 40 caracteres en el viaje (se limpian espacios de más). No se valida el formato ni se exige que sea único por ahora; se busca por coincidencia parcial.
- **Planilla de carga (FB-023)**: al importar un Excel que tiene una hoja «Instrucciones» (la planilla de carga), cada módulo lee solo su hoja por nombre (sin distinguir mayúsculas ni acentos); si no está, se rechaza con aviso en vez de leer otra hoja. Un Excel común se sigue leyendo desde su primera hoja. Las filas que contienen “borrar esta fila” (ayuda) se ignoran. Las listas desplegables avisan pero no bloquean un valor nuevo: la validación real es la de la importación.
- **Importación sobre registros ya cargados (FB-024)**: una fila se considera ya cargada si coincide la patente o el CUIT/CUIL, o todos los campos del nombre del registro (ej. razón social; apellido y nombre). En ese caso solo se guardan los campos que en la base están vacíos (revalidados en el servidor al confirmar); lo cargado nunca se pisa y los datos viejos del resto de la ficha no se revalidan. Si el archivo no agrega nada, la fila queda “sin cambios”. Completar requiere el permiso de editar del módulo; cada cambio queda auditado.
- **Ingeniero agrónomo por campo**: su comisión se calcula tras la cosecha con la regla vigente de ese agrónomo (la de su cultivo o la general), por escalas de rendimiento, y guarda la copia de la regla (cambiarla después no altera lo calculado). Una regla de un agrónomo no se puede aplicar a un campo que no está a su cargo. Recalcular no duplica: las ya calculadas o aprobadas se saltean.

## Campos, arrendamiento y costo por lote (FB-080)
- **Campo**: hectáreas totales, tenencia y **arrendamiento** por campaña: monto por ha (pesos o USD), grano por ha (quintales; soja, maíz, trigo, girasol o sorgo) o kilos de carne por ha. En un campo **propio** es el **valor estimado**. Costo de la campaña = valor por ha × hectáreas del campo.
- **Lotes por campaña**: el uso del lote (agricultura con cultivo, o ganadería) se identifica por campaña. Varias filas del mismo lote en una campaña son cosechas sucesivas sobre la **misma tierra** (cuentan una vez).
- **Reparto automático**: el costo del campo se reparte entre los lotes en uso según sus hectáreas (las ha sin usar quedan repartidas entre ellos según su %; se informan aparte con lo que costaron). Dentro de un lote con varias cosechas, se reparte entre ellas según sus hectáreas. La suma siempre da exacto el total.
- **Cotizaciones**: para convertir un movimiento se usa la del **día** o, si ese día no hubo, la del **último día hábil anterior**. Al registrar un pago se exige una cotización de hasta 10 días antes. Quintales → pesos: qq × pizarra ($/t) ÷ 10.
- **Pagos del arrendamiento**: en la unidad del contrato (monto, qq o kg), valuados al día del pago y guardados con la cotización usada (no cambian si la cotización se corrige después). Se anulan, no se borran. Lo pendiente se valúa con la última cotización (o la del último día de la campaña si ya terminó).
- **Dólares**: el costo de producción y el ingreso de cada cultivo se pasan a USD movimiento por movimiento con el dólar de su fecha (la maquinaria propia, con el de la última labor).
- **Ganadería aparte**: los costos de campos son agrícolas. La parte del costo del campo que corresponde a los lotes con ganadería (por sus hectáreas, incluida su parte de las ha sin usar) se calcula pero **no se suma** al costo agrícola: se lleva aparte (más adelante, por mes).
- **Lotes con pérdida**: cultivos ya cosechados con resultado negativo.

## Estado de resultados de camiones (FB-081)
- Mes a mes, de la flota completa o de un camión (tractor). **Facturación**: importe de los viajes con camión propio a clientes que **no** son la propia empresa (cliente interno). Los viajes internos no facturan, pero su comisión sí es costo.
- **Liquidación choferes**: comisión de cada viaje + sueldo fijo mensual completo, repartido entre los camiones según los viajes del chofer en el mes (sin viajes: solo en la flota completa).
- **Gastos de viajes**: gastos de los viajes salvo peajes (van en su línea). **Mantenimientos**: costo total del mantenimiento (repuestos + mano de obra, o servicio completo) y cubiertas.
- **Gastos de flota** por categoría: leyes sociales; gastos fijos (seguro, patente, rastreo satelital); revisión técnica (VTV/RTO); otros (lavado, multa, otro). Los gastos de un acoplado van al tractor con el que viajó ese mes (o al de su equipo).
- **Amortización**: valor mensual por camión, vigente desde el mes cargado hasta que se carga otro; se guarda el historial.
- **Importación de gastos**: un gasto ya cargado (misma factura para el camión, o mismo camión, fecha, tipo e importe) no se vuelve a importar; todo o nada.
- **Litros / km**: litros cargados ÷ km por odómetro de las cargas, solo de camiones con odómetro en el mes.

## Módulos deshabilitados (FB-082)
- `MODULOS_DESHABILITADOS` (`src/lib/permisos-catalogo.ts`): sus permisos no se otorgan a nadie, ni al administrador, aunque estén guardados en el rol o en el usuario. Hoy: todo Finanzas (facturación, cobranzas, facturas de proveedores, pagos, cuentas corrientes, caja y bancos). Volver a habilitar es sacar el módulo de esa lista (los permisos guardados vuelven a valer).

## Tarifas, secciones por usuario y Ganadería (FB-076 a FB-078)
- **Cambio de tarifas** de un viaje (también finalizado): cliente hasta que tenga factura; chofer hasta que esté en una liquidación; fletero siempre. Se recalculan importe, importe del chofer y su comisión (con el % ya guardado en el viaje o el de la ficha) e importe del fletero, con las toneladas liquidables (descarga, o carga si no hay). No aplica a viajes cancelados ni a los viejos por km. Auditado.
- **Secciones por usuario**: cada grupo del menú es una sección; habilitarla = los permisos del rol en esa sección (o solo «ver» si el rol no tiene ninguno); deshabilitarla = denegar todos sus permisos. Se guarda como excepciones del usuario; el Administrador ve todo. Los módulos deshabilitados para todos (Finanzas) no se tocan.
- **Ganadería**: módulo `ganaderia` (ver, editar, exportar) en su propio grupo. Cargar/terminar/anular ganado en un lote exige `ganaderia.editar`. La pantalla muestra los usos ganaderos de la campaña con la parte del costo del campo por hectáreas (la misma que se saca del costo agrícola).

## Km por camión y mes (FB-088)
- Un dato por camión (tractor) y mes: km totales, entero, de 0 a 500.000. Los meses futuros no se aceptan. Un equipo (tractor + acoplado) se carga a su tractor; un acoplado no admite km.
- Cargan e importan solo quienes tienen `km_equipos.editar`, que de entrada son Administrador y Administración. Los operarios de combustible no tienen el permiso.
- Volver a cargar un mes reemplaza el valor, y vaciarlo lo quita. Todo queda en la auditoría (módulo km_equipos).
- Informe diario del GPS (FB-089): las filas con fecha del día se suman por camión y mes y se redondean al km entero. Una fila idéntica a otra (todas las columnas salvo el número de orden) se cuenta una sola vez; si la fila del mismo día tiene datos distintos, se suman las dos. La vista previa avisa en ambos casos. Un mes así importado reemplaza al cargado antes, igual que con la planilla mensual.
- Resultado de camiones: los km del mes son los informados; si un camión no tiene dato, salen del odómetro de las cargas. Litros/km = litros cargados ÷ esos km.

## Volver a importar viajes (FB-097)
- Una fila es de un viaje ya cargado si tiene la misma carta de porte y cliente, o (sin carta de porte) la misma fecha, chofer y toneladas. No se crea otro viaje.
- Se completan solo los datos vacíos del viaje: km, tarifa (si no tiene, y no está facturado; también la del chofer si no tiene y no está liquidado, con el % de su ficha), carta de porte, cereal, origen/destino «sin especificar», campo y lote, neto, observaciones. Un dato ya cargado nunca se reemplaza; si difiere, se avisa en la vista previa. Sin nada para completar, la fila no se importa. Queda en la auditoría del viaje.

## Ajustes del chofer en el resultado (FB-102)
- Cada ajuste se clasifica: Liquidación del chofer, Gastos de viaje o No va al resultado (vacío = sin clasificar: no va, y se avisa). La clasificación no cambia la cuenta corriente.
- En el resultado de camiones, en el mes de la fecha del ajuste: a favor del chofer suma costo, en contra lo resta; se reparte entre los camiones según los viajes del chofer ese mes (sin viajes, a la flota completa). Anulados no cuentan.

## Distancias por recorrido (FB-100)
- Un recorrido es el par de lugares sin importar el sentido (ida y vuelta, mismos km). Los lugares «sin especificar» no cuentan.
- Se aprende del primer viaje con km de ese recorrido (formulario o importación) y no se reemplaza con viajes posteriores; a mano (Distancias) sí se reemplaza.
- En el formulario, los km se proponen solo si el campo está vacío. Al editar un viaje, los km se conservan si no se mandan. Km: entero de 0 a 5.000.

## Km cargados (FB-099)
- Km recorridos del mes = km por mes informados de cada camión (o, si no hay, los del odómetro de las cargas). Km cargados = Σ km cargados de los viajes del mes del camión (o km reales si el viaje no los tiene). % km cargados = km cargados ÷ km recorridos × 100 (con 1 decimal; «—» sin km recorridos).

## Liquidación de choferes en el resultado de camiones (FB-098)
- Liquidación choferes = comisión de cada viaje del mes + sueldo fijo del mes repartido entre los camiones según los viajes del chofer (sin viajes, va a la flota completa). El desglose muestra cuánto corresponde a cada chofer (comisión de sus viajes + su sueldo fijo) y suma exactamente la línea.

## Estado de resultados agrícola (FB-084)
- Por campaña (ciclo) y campo, con los usos agrícolas de sus lotes (la ganadería va aparte).
- Ingreso: el de cada siembra (viajes de mercadería propia: neto × pizarra del día; si no hay, cosechas cargadas).
- Insumos de labores por categoría del artículo: semilla e inoculante → Semilla; herbicida, fungicida, insecticida → Herbicidas y fitosanitarios; fertilizante → Fertilizantes; el resto → Otros.
- Labores por tipo: labranza, rastra, disco, cincel, «suelo» → Movimiento de suelo previo; fumigación o pulverización → Comisión fumigadores; fertilización → Comisión fertilizadores; drones → Comisión drones. Otras con contratista → Servicios de terceros; sin contratista → Otros. Si la labor no tiene importe, se usa ha × precio por ha vigente del tipo de labor (el último con fecha «desde» ≤ fecha de la labor). El combustible cargado a la labor va a Combustible.
- Gastos agrícolas (de una campaña/cultivo, ya repartidos entre siembras) → la línea según el nombre de su categoría.
- Gastos de la campaña: sin campo, se reparten por ha sembradas de cada campo sobre el total; con campo, van enteros a ese campo.
- Arrendamiento: la parte agrícola del costo del campo (incluye las ha sin usar, sin la parte de la ganadería).
- Comisión de ingenieros: las comisiones agrícolas calculadas (no anuladas) de las siembras.
- No suma el flete con camiones propios ni la maquinaria propia. En dólares, cada importe con el dólar de su fecha.

## Neto de la mercadería propia e ingreso agrícola (FB-085)
- Por viaje de mercadería propia: % de merma (humedad + basura) o toneladas netas; el otro se calcula sobre lo descargado (o lo cargado si no hay descarga). Si vienen los dos, mandan las toneladas netas. Las netas no pueden superar lo descargado; la merma va de 0 a menos de 100 %.
- El secado y la limpieza son propios: no tienen costo, solo reducen los kilos.
- Ingreso de un cultivo en la campaña = Σ (toneladas netas del viaje, o lo descargado si no hay neto) × pizarra de Rosario del día del viaje (último día hábil anterior). Sin viajes, el ingreso es el de las cosechas cargadas.

## Consumo por equipo con km por mes (FB-095)
- Si las cargas de un equipo no permiten medir por odómetro (tanque lleno a tanque lleno), el consumo se calcula con los km por mes informados. Entran los meses con km > 0 y con cargas que tienen todas litros: km/l = km ÷ litros, l/100 km = litros ÷ km × 100, $ por km = gasto ÷ km.
- Filtro por período (FB-096): litros, gasto y cargas son los del período. Por odómetro cuentan los tramos que terminan en el período (el tanque lleno anterior puede ser previo). Con km por mes entran los meses del período (completos). Un equipo sin cargas en el período no aparece.
- Con 2 meses o más, se alerta un mes cuyo l/100 km supera el promedio del equipo en más de CONSUMO_DESVIO_PORC.

## Importación de combustible (FB-090)
- Solo con `combustible.importar` (Administrador y Administración). Cargar a mano sigue con `combustible.crear`.
- Una fila es una carga: día (no futuro), dominio (patente o interno; no un acoplado), litros (más de 0 y hasta 2.000) e importe (más de 0). El precio por litro es importe ÷ litros, redondeado a 2 decimales; el importe se guarda tal cual.
- El proveedor se busca por razón social (sin tener en cuenta S.A., S.R.L., etc.) o por CUIT. Si no existe, se da de alta con rubro «Combustible», uno solo por nombre aunque aparezca en varias filas.
- Duplicado = mismo dominio, día, litros e importe (en el archivo o ya cargado): error. Todo o nada al confirmar.
- Las cargas importadas no tienen odómetro y se guardan sin «tanque lleno»: suman en costos y litros del mes, pero no en el consumo «tanque lleno a tanque lleno».

## Pago a choferes: filtro y monto pagado (FB-086/087)
- El filtro Desde/Hasta del pago usa la fecha de cierre de cada liquidación y la fecha de cada ajuste o adelanto; al cambiarlo quedan tildados solo los pendientes del período.
- **Monto pagado** ≥ total de lo elegido. Si es mayor, la orden de pago lleva un renglón «Pagado de más» y se crea un adelanto por la diferencia (misma fecha y medio), pendiente de descontar en el próximo pago. En la cuenta corriente el pago figura por lo que canceló y la diferencia como ese adelanto; el saldo queda en contra del chofer por lo pagado de más. Caja/banco registra el monto pagado real.
- Ese adelanto solo se anula anulando la orden de pago que lo generó; si ya se descontó en otra orden, hay que anular esa primero.

## Seguridad, backups y auditoría (Etapa 10)
- **Backups**: uno automático por día (verificado; se conservan los últimos 14), más los manuales y los previos a actualizar/restaurar. Se considera un problema no tener backup en 48 horas o que el automático falle (alerta y DIAGNOSTICAR). Restaurar siempre hace antes un backup del estado actual. La descarga de un backup (contiene todos los datos) exige configuracion.configurar y queda auditada.
- **Contraseñas**: mínimo 8 caracteres con letras y números. Cada usuario puede cambiar la suya (exige la actual); al cambiarla se cierran sus otras sesiones. Un administrador puede resetear la de otro usuario (cierra todas sus sesiones).
- **Ingreso**: 5 intentos fallidos bloquean el usuario 15 minutos; 20 fallidos desde una misma conexión la bloquean 15 minutos. Los ingresos, fallidos, bloqueos, cambios de contraseña, cierres de sesión, cambios de permisos y descargas de backup quedan en la auditoría ("solo seguridad").
- **Auditoría**: se registra quién, cuándo, qué operación, sobre qué registro y qué cambió (antes/después). No se puede editar ni borrar desde el ERP.

## Dashboard, alertas y reportes (Etapa 9)
- **Mismos números en todos lados**: el dashboard y los reportes usan los mismos cálculos que las pantallas de cada módulo (rentabilidad, resultados agrícolas, cuentas corrientes, stock). No hay fórmulas paralelas.
- **Variaciones**: el mes en curso (hasta hoy) se compara con el mes anterior completo; los indicadores de transporte, con el mes anterior hasta el mismo día. Si el valor anterior es 0 se muestra "sin datos".
- **Alertas**: se calculan al momento (no se guardan) y desaparecen solas al resolverse lo que las origina. Cada categoría se muestra solo a quien tiene el permiso de ese módulo. Cubiertas: aviso al superar los km de revisión (parámetro CUBIERTA_KM_REVISION, 80.000 km) o si están en reparación o retiradas demasiado tiempo.
- **Reportes**: exigen reportes.ver y el permiso del módulo del reporte; descargarlos exige reportes.exportar y queda en la auditoría (reporte, formato y filtros). En pantalla se muestran hasta 500 filas; la descarga incluye todas. El CSV usa ";" y coma decimal (Excel en español); el PDF es apaisado con los filtros aplicados, totales y número de página.
- Los viajes cancelados y las órdenes de compra canceladas figuran en sus reportes con importe 0.

## Costos y rentabilidad (Etapa 8)
- **Una operación, un solo registro**: la rentabilidad toma cada importe una sola vez desde el módulo que lo registra — viajes (tarifa, comisión, peajes, viáticos, otros gastos), combustible (cargas), mantenimiento (repuestos al costo del stock + mano de obra), cubiertas (costo de compra al instalarse por primera vez + reparaciones y recapados), gastos de flota, labores e insumos, gastos agrícolas.
- **No son costo**: las compras de stock (hasta que se consumen), las facturas de proveedores (son deuda), los pagos y cobranzas (son dinero) y el pago de una liquidación de chofer (el costo ya está en sus viajes). Excepción: una factura de proveedor marcada como **gasto de estructura** (honorarios, alquileres, servicios) — nunca una de una orden de compra.
- **Rentabilidad por camión**: ingresos de sus viajes − chofer (comisiones + sueldo fijo prorrateado al período y repartido entre los camiones que manejó) − combustible − peajes/viáticos/otros gastos de viaje − mantenimiento − cubiertas − seguros, patentes y VTV − otros gastos de flota. Los costos del acoplado se reparten entre los tractores con los que viajó en el período (si no viajó, al tractor de su equipo). Km: odómetro de las cargas (última lectura del período − última anterior). Costo/km, ingreso/km, días con viaje, días parado (estados que cuentan como parado) y % productivo (días con viaje / días del período). Los km cargados/vacíos no se calculan porque los viajes no registran km (FB-008).
- **Costo completo de cada viaje**: directo (fletero, comisión, gastos, combustible cargado al viaje) + parte del sueldo fijo del chofer + parte de los costos del camión (mantenimiento, cubiertas, seguros, combustible no imputado) según lo facturado por cada viaje. La suma de los costos de los viajes de un camión es exactamente su costo total. Con esto se agrupa por **cliente, chofer, circuito (origen → destino) y fletero**.
- **Agricultura**: el resultado de cada siembra suma ahora la **maquinaria propia**: costo de cada máquina en la campaña (mantenimiento, cubiertas, gastos y combustible no cargado a labores) ÷ hectáreas que trabajó, × hectáreas de cada labor. Las labores con contratista no suman maquinaria (su costo es el del servicio). El "costo propio" de una labor representa la mano de obra/operador.
- **Estado de resultados del período** por área (Transporte, Agricultura, Estructura), sin duplicar: los fletes de cosecha propia sin facturar son internos (no suman ingreso); el transporte de la cosecha no se resta en Agricultura (propio en camiones, contratado en fleteros); el combustible cargado a labores va en Agricultura y no en Maquinaria. Agricultura se toma por fecha de cada operación (para campaña/lote/cultivo, Resultados agrícolas).
- **Centros de costo configurables** (Configuración → Centros de costo), con un área para agrupar en el estado de resultados. El código no se cambia una vez creado. Se usan en órdenes de compra, facturas de proveedores y gastos directos de caja/banco.
- **Pago de liquidaciones**: al marcarla pagada se puede indicar la caja o banco; se genera el movimiento de tesorería (no un gasto).
- **Importación de viajes ya realizados (FB-061)**: la tarifa de la planilla es **$ por tonelada** y los **kilos son de descarga** (destino; también se toman como carga, no hay dato de merma). Importe = toneladas × tarifa. Al chofer se le toma la misma tarifa y su comisión es el % de su ficha (sueldo fijo: sin comisión). La unidad es la que tiene asignada el chofer: con unidad, Finalizado; sin unidad, Pendiente. Sin origen/destino: «Origen sin especificar» / «Destino sin especificar». No cambia el estado actual de los camiones (son viajes pasados). Un viaje Finalizado no se edita (regla general).
- **Duplicados al importar viajes (FB-062)**: el N° de carta de porte / remito es único **por cliente**. Repetido con el mismo cliente (ya cargado o en el mismo archivo) → error, no se importa; con otro cliente → se importa.
- **Liquidación vs. pago (FB-065)**: la liquidación es solo lo ganado (sueldo fijo + comisión por viajes + viáticos de los viajes). Adelantos y ajustes (adicionales/descuentos) van a la cuenta corriente del chofer y se descuentan/suman en la orden de pago, que muestra su detalle.
