# Registro de cambios

## v0.79.0 — Inventario con lotes y filtro por proveedor en combustible (2026-12-04)
- **Importar artículos vs. importar insumos** (FB-326): en **Artículos → Importar** hay un aviso con el botón **«Ir a Importar insumos (con stock)»**: esa pantalla no carga stock. Si igual se sube ahí el inventario (con depósito y existencia), lo detecta y dice dónde subirlo.
- **Importar el inventario con lotes** (FB-325): la importación de insumos (Insumos agrícolas → Importar) ahora lee la columna **Lote** (y **Vencimiento**, si viene). Los renglones del mismo producto y depósito son **sus lotes**: la cantidad del depósito es la **suma** de los lotes (antes tomaba solo el primer renglón) y cada lote queda con su cantidad, su costo y su vencimiento. El precio de costo del insumo es el promedio de sus lotes. Al volver a subir el inventario, cada lote queda con la cantidad del archivo y los lotes que ya no vienen quedan en 0. La vista previa dice qué lotes trae cada producto.
- **Combustible: filtrar por proveedor** (FB-324): en el listado de cargas de combustible hay un filtro nuevo **Proveedor** (los proveedores que tienen cargas, o «Sin proveedor»), junto a equipo y fechas. El total de litros e importe de arriba es el de lo filtrado. Botón «Quitar filtros».

## v0.78.0 — Stock por lote, movilidades, cisternas, cajas por usuario, orden de carga por cereal y CTG / descarga en la liquidación (2026-12-04)
- **Editar viajes finalizados** (FB-323): todos los viajes se pueden editar, también los **finalizados**, **hasta que entran en una liquidación** (si la liquidación se anula, se vuelve a poder). Un viaje finalizado sigue finalizado al corregirlo y no cambia el estado de los equipos. Si está **facturado**, se puede corregir todo menos el cliente y lo que cambia el importe del flete (toneladas o tarifa del cliente). Los viajes anulados no se editan.
- **Cisternas** (FB-322): en **Acopio de combustible**, al crear uno se elige el tipo: **Tanque** o **Cisterna**. En la salida de un acopio, en lugar de «Campo» ahora está **«Cisterna»**: se elige la cisterna y esos litros **entran como stock de la cisterna**, al mismo costo por litro (queda «Desde <acopio>» en la cisterna). Después, desde la cisterna se informa el uso como en cualquier acopio (equipo / camioneta, otra cisterna u otro). Anular la salida o el ingreso en la cisterna anula los dos; si la cisterna ya usó esos litros, no deja. Las salidas a campo cargadas antes quedan como estaban. Migración aditiva: columna `tipo` en acopios y `cisterna_id` / `vinculado_id` en sus movimientos.
- **Movilidades** (FB-321): solapa nueva en **Flota**, al lado de Maquinaria, para camionetas, autos, utilitarios y motos. Cada movilidad lleva **dominio**, **descripción**, **responsable** y **año** (además de tipo, marca, modelo, kilómetros y observaciones). Si no se cargan, el interno es el dominio, el tipo es «Pick-up» y el estado «Disponible». El dominio no se repite. Se **importan** desde Excel con «Importar» (columnas Dominio, Descripción, Responsable, Año…); volver a subir el archivo no duplica. Son equipos como cualquier otro: **cargan combustible** (también desde el acopio) y tienen mantenimientos. Las camionetas cargadas antes en Maquinaria quedan ahí. Migración aditiva: columnas `descripcion` y `responsable` en equipos, y los tipos Pick-up, Auto, Utilitario y Moto.
- **Stock de insumos por lote** (FB-320): cada producto puede tener **varios lotes en cada depósito, cada uno con su cantidad y su vencimiento**. En **Stock**, la columna «Por depósito» muestra los lotes de cada depósito (ej. «Lote A 50 (vence 28/02/2027) · Lote B 30»). Al **ingresar** (ingreso directo o recepción de una orden de compra) el lote y el vencimiento que se cargan forman el lote; si se repite el mismo lote, suma. En las **salidas se elige el lote a mano**: aplicación de insumos en una **labor**, **transferencia** entre depósitos (el lote pasa al otro depósito con su vencimiento), **baja** y **ajuste por conteo** (se cuenta un lote; también se puede cargar un lote nuevo encontrado al contar, con su vencimiento). Si en ese depósito hay un solo lote, no hace falta elegir. No deja sacar de un lote más de lo que tiene. Al anular una labor, lo aplicado vuelve a su lote. El stock que ya estaba cargado (y lo que entra sin lote) queda como **«Sin lote»**. Los repuestos de un mantenimiento y lo que baja al importar el inventario salen solos, primero de lo «sin lote» y después de los lotes que vencen antes. **Vencimientos próximos** ahora muestra lo que **queda** de cada lote (y en qué depósito). Los movimientos muestran el lote. Migración aditiva: tabla `stock_lotes` (el stock actual se copia como «sin lote»).
- **Cajas y bancos por usuario** (FB-319): en **Usuarios → (usuario) → Cajas y bancos que ve** se elige **Todas** (como hasta ahora, incluye las que se creen después) o **Solo las tildadas**. Con «solo las tildadas», el usuario ve y usa únicamente esas cajas y bancos: en Tesorería (saldos, últimos movimientos y el detalle de cada cuenta; una caja no habilitada no se abre), en los selectores de cuenta de cobranzas, pagos a proveedores, pagos a choferes, transferencias e ingresos / egresos, en el tablero y en «Descargar todo para análisis». Al guardar cualquier operación el sistema vuelve a controlar que la cuenta esté habilitada (también para anular un movimiento de caja). El Administrador ve siempre todas. Lo que puede hacer con esas cajas lo siguen decidiendo sus permisos. Migración aditiva: columna `cuentas_tesoreria` en usuarios.
- **Liquidación de chofer: CTG y toneladas de descarga** (FB-318): en la **nueva liquidación** (lo pendiente de liquidar) se agregan las columnas **CTG** y **t descarga / aforo**; en el **detalle** y en el **PDF** (que ya tenían Rto / CTG) se suma **t descarga / aforo**. Si el viaje se afora y tiene las toneladas de aforo, se muestran esas con la marca «(aforo)»; si no, las toneladas descargadas en destino. La columna de toneladas de siempre pasa a llamarse «t carga».
- **Orden de carga: campos con el cereal** (FB-317): primero se elige el **cereal** y la lista de **Campo (origen)** muestra solo los campos que lo tienen cultivado (siembras sembradas o en cosecha de campañas no cerradas, según Agricultura). «Mostrar todos los campos» vuelve a la lista completa; si ningún campo lo tiene cultivado, se muestran todos con un aviso. Si se cambia el cereal y el campo elegido no lo tiene, el campo se borra para volver a elegirlo.
- **Ingresar plata → Otro ingreso** (FB-316), en la ficha de cada caja o banco: se sacó el campo **Categoría**. Ahora se carga solo fecha, importe y detalle; el ingreso queda como «Otro». Los ingresos ya cargados conservan su categoría.

## v0.77.0 — Descargar todo para análisis, importar insumos y orden de carga (2026-12-03)
- **Aviso de actualización como notificación** (FB-315): cuando se avisa que el sistema se va a actualizar (Auditoría → avisar actualización), a cada usuario conectado le aparece, además del cartel amarillo, un **mensaje emergente abajo a la derecha (tipo WhatsApp) con un sonido**, con la cuenta regresiva y el botón «Entendido». Aparece al llegar el aviso (dentro de los 30 segundos) y otra vez cuando faltan 2 minutos. Si el sistema está en otra pestaña o minimizado y la persona tocó «Avisarme también con el sistema minimizado» (el navegador pide permiso una sola vez), sale además como **notificación de Windows / del celular**. A quien programó el aviso no le aparece. El sonido puede no salir si la persona todavía no tocó nada en la pantalla desde que la abrió (el navegador lo bloquea).
- **Acopio de combustible** (FB-314), en Flota → **Acopio de combustible** (y botón en Combustible): se pueden tener **varios acopios** (tanques). Cada uno lleva sus **litros** y su **costo promedio por litro**. **Ingreso**: litros, precio por litro, proveedor y comprobante. **Salida**: litros y **para qué se usó**: un **equipo o camioneta** (por dominio; queda como carga de combustible de ese equipo, así suma a su consumo y a la rentabilidad de la flota), un **campo** (queda como gasto agrícola «Combustible» del campo en la campaña, repartido entre sus siembras; si el campo no tiene siembras, la salida queda igual con un aviso) u **otro** (texto libre, con el dominio si es un vehículo que no está cargado). Las salidas van al costo promedio del acopio y no dejan sacar más de lo que hay. **Ajuste por medición** (litros medidos y motivo). Cada movimiento se puede **anular** (vuelven los litros y se anula la carga o el gasto que generó; un ingreso no se anula si esos litros ya se usaron). Mismo permiso que Combustible. Migración aditiva: tablas `acopios_combustible` y `movimientos_acopio`.
- **Turnos / cupos con filtros** (FB-310): **rango de fechas** (desde / hasta, hasta 3 meses; las flechas mueven el rango) y filtros por **cliente**, **campo** (el campo del viaje o el origen con su nombre), **producto** y destino. Los viajes se agrupan por día y origen, cada uno con su numeración. El Excel baja lo mismo que se ve.
- **Orden de carga** (FB-309), en Turnos / cupos → «+ Orden de carga»: fecha, campo, contratista, cereal, transporte propio (patente del chasis = equipo, y chofer) o tercero (fletero, patente y chofer a mano), tipo (batea, equipo, vulcano), destino, hora y turno. Al guardarla se **crea el viaje con su número** con la fecha, el campo como origen (y grano propio de ese campo; si el campo no está en Orígenes y destinos, se crea el lugar), el destino, el cereal, el transporte y el turno; los kilos de origen se cargan después en el viaje. El viaje queda **«A completar»** (en el listado, el detalle, Turnos / cupos y el Excel): el cliente es provisorio y al editarlo hay que elegir el real; recién ahí deja de estar a completar. En el viaje se puede modificar todo. Un turno no se puede repetir en el mismo campo y día. «Anular orden» anula también su viaje. El Excel de turnos suma Orden de carga, Tipo, Contratista y Kilos origen. Migración aditiva: tabla `ordenes_carga` y columna `a_completar` en viajes.
- **Choferes y equipos de los fleteros** (FB-313): en la ficha de cada fletero hay dos listas nuevas: **choferes** (nombre y apellido en un solo campo y **CUIL**) y **equipos** (dominio del camión y del acoplado). Al cargar un viaje o una orden de carga con ese fletero, se eligen de esas listas y se completan los dominios, el chofer y su CUIL (también se pueden escribir a mano). El CUIL del chofer del fletero se ve en el viaje y en el Excel de turnos. **No se repiten**: el CUIT entre fleteros y proveedores, el CUIL entre choferes propios, ni el CUIL entre choferes de fleteros (ni con uno propio); el aviso dice con quién choca.
- **CTG y remitos sin repetir** (FB-312): al cargar o editar un viaje (y al importarlos desde Excel), una **CTG** (10 dígitos o más) no se puede repetir en **ningún** viaje, sea del cliente que sea; un **remito** (cualquier otro número) no se puede repetir **para el mismo cliente** (entre clientes distintos sí). Los viajes anulados no cuentan. La CTG se guarda solo con los dígitos (sin guiones ni espacios). Si ya había repetidos cargados de antes, Viajes muestra un aviso con los números y los viajes para corregirlos.
- **Importar el inventario tal como sale del sistema anterior** (FB-311): la importación de insumos acepta también el formato con **un renglón por producto y depósito** (Artículo, Denominación, Ex. física, Depósito, Grupo, Costo (USD), Stock valorizado, Venta USD): junta los renglones de cada producto, crea los depósitos que falten y toma los precios en dólares si los títulos dicen USD. «Stock valorizado» no se importa (lo calcula el sistema). Un precio en 0 se toma como «sin precio». Sin columna «Unidad», el insumo queda en **unidad (envase)**: la cantidad cuenta bidones, bolsas o cajas (el aviso dice qué trae cada envase según el nombre).
- **Importar insumos con stock y precios** (FB-308): en Insumos agrícolas → **Importar** (pantalla nueva). Sirve la planilla del proveedor tal cual (Artículo = código, Denominación, Grupo) o la **planilla de insumos** que se descarga ahí (trae lo cargado y una columna por depósito). Por insumo: **código**, producto, grupo (coadyuvantes, fertilizantes, herbicidas, fungicidas, insecticidas, inoculantes / curasemillas, semillas, varios), unidad (si falta, se saca del nombre: «x20lt» → litros, «x20kg» → kg), **precio de costo**, **precio de venta** y moneda, y **una columna por depósito (sucursal) con la cantidad**: queda como el stock de ese depósito (si sube entra la diferencia al precio de costo —en pesos; si es en USD, al dólar del día—; si baja sale como ajuste; celda vacía no toca). Los depósitos que no existen se crean. Los renglones repetidos se importan una vez y volver a subir el archivo actualiza (por código o por nombre), no duplica. Vista previa con errores y avisos antes de confirmar. La ficha del insumo suma Código, Precio de costo, Precio de venta y Moneda. Migración aditiva: columnas `codigo`, `precio_costo`, `precio_venta`, `moneda_precio` en artículos.
- **Descargar todo para análisis** (FB-307), arriba en **Reportes**: un solo Excel con una hoja por tema y un **Índice** al principio. Se eligen los meses para transporte (por defecto, los últimos 12) y la campaña agrícola. Trae: rentabilidad por camión, estado de resultados de la flota y comparativo por tractor, rentabilidad por viaje, cliente, chofer, circuito y fletero, comparativo mensual, combustible y mantenimientos; estado de resultados agrícola (consolidado, por campo, por cultivo y por lote); **lotes cosechados y sin cosechar** con ingreso, costos y margen; **arrendamientos** (total de la campaña, pagado y lo que falta pagar, por contrato); ocupación de campos y lotes; comparativo de campañas; contratos de venta; stock de cereal; caja y bancos; deudas (si el módulo está habilitado); stock valorizado y órdenes de compra; stock de hacienda. Solo incluye lo que el usuario tiene permiso de ver; los números salen de los mismos servicios que las pantallas.

## v0.76.0 — Fletero a mano y turnos / cupos (2026-11-30)
- **Menú**: se sacó el recuadro «Próximas etapas» de abajo del menú (las etapas 9 y 10 ya estaban hechas desde la v0.9.0 y la v0.10.0).
- **Viaje con fletero** (FB-303): con «Equipo de tercero (fletero)» ahora se escriben a mano el **dominio del camión**, el **dominio del acoplado** (opcional) y el **chofer**. Se ven en el detalle del viaje, en el listado (columnas Tractor / Acoplado y Chofer / fletero), en el tablero de transporte y en el CSV de viajes; el retorno automático los copia.
- **Turnos / cupos** (FB-304/305): pantalla nueva en Transporte (y botón en Viajes). Se elige el **día** y los viajes de ese día aparecen **agrupados por origen**: en cada origen los turnos son **correlativos (1, 2, 3…)** según cuántos viajes tenga. «Numerar 1, 2, 3…» los numera solo; después se pueden cambiar a mano (sin repetir en el mismo origen) y agregar hora y N° de cupo (opcionales). **Descargar Excel** baja el día por origen y turno, con viaje, cliente, destino, producto, CTG, dominios, chofer y DNI. Migración aditiva: columnas del fletero y del turno en viajes.

## v0.75.0 — Movimientos entre campos en el stock (2026-11-27)
- **Arrastrar en el calendario** (FB-302): los eventos y pagos cargados a mano se pueden **arrastrar de un día a otro** en la grilla (en la compu). Los vencimientos del sistema no se mueven (su fecha sale del documento, la licencia, etc.) y los que se repiten se cambian desde «Editar». En el celular, la fecha se cambia desde «Editar».
- **Calendario más simple** (FB-301): botón **«+ Nuevo evento»** arriba, que abre una ventana para cargar los datos (también al tocar «Editar»). La columna de la derecha muestra **solo lo pendiente**: pagos sin pagar, vencimientos y eventos que todavía no pasaron, del mes o del día que se toque en la grilla («Ver todo el mes» vuelve al mes). Lo ya pagado o pasado de ese día queda plegado debajo.
- **Lo movido descuenta del stock** (FB-300): lo que el encargado informa en el parte como «movimiento entre campos» se descuenta del stock de ese campo (por categoría) el mismo día, igual que los nacimientos suman. Así el conteo del encargado da bien. A dónde fueron lo indica la oficina: en Ganadería → Stock aparece el aviso **«Animales movidos por el encargado sin indicar a dónde fueron»** con el link **«Indicar a dónde fueron»** (y en Partes diarios, «Falta indicar a dónde fueron N» o «✓ destino indicado»). Ese traslado suma en el campo de destino sin volver a descontar del origen; si fueron a varios lugares se carga uno por destino, y no deja indicar más de lo que falta.
- **Traslado de hacienda a un tercero** (FB-299): al cargar un traslado (Ganadería → Stock, o desde «Cargar a dónde fueron» en Partes diarios), en «Va a» se puede elegir otro campo o **«Un tercero (fuera de la empresa)»**, con el nombre de a quién. Los animales salen del campo y no entran en ningún otro; en la evolución del stock se ve «Traslado a un tercero (nombre)». Si fueron a varios destinos, se carga un traslado por cada uno. Migración aditiva: columna `destino_tercero`.

## v0.74.0 — Calendario (2026-11-27)
- **Calendario** (FB-295), en el menú debajo de Alertas: vista mensual (de lunes a domingo) con **los vencimientos que ya están en el sistema** y **eventos cargados a mano**. Se pasa de mes con ‹ ›, «Hoy» vuelve al mes actual, y al tocar un día se ve todo lo de ese día a la derecha.
- Vencimientos, según lo que cada usuario puede ver: documentación de camiones y choferes (VTV, seguros…), licencias de conducir, contratos de arrendamiento de los campos, insumos con vencimiento, services por fecha, fecha límite de entrega de los contratos de venta y vencimiento de las facturas de flete de los egresos. Ámbar = vence ese día; rojo = ya venció. Cada uno abre su ficha.
- Eventos: fecha, hora (opcional: sin hora es todo el día), qué es y detalle. Se editan y se eliminan desde el día. Los ven todos los que tienen el calendario. Quedan en la auditoría.
- **Parte de hacienda: movimientos entre campos** (FB-298): en el celular del encargado hay una pregunta nueva **«¿HUBO MOVIMIENTO ENTRE CAMPOS?»** con SÍ / NO, como las otras; si es SÍ se abre la lista para poner cuántos de cada tipo. Es solo para informar: no cambia el stock. A qué campo (o campos) fueron lo carga la oficina como «Traslado» en Ganadería → Stock; en Partes diarios aparece la columna **Movidos** con el link **«Cargar a dónde fueron»**, que abre el traslado con el campo y la fecha ya puestos. Migración aditiva: columna `movidos` en los partes.
- **Repetir y avisar por mail** (FB-297): un evento puede repetirse **cada semana, cada mes o cada año** (opcional «hasta»); los mensuales del 29-31 caen en el último día de los meses más cortos. Si es un pago que se repite, cada fecha se marca pagada por separado. Cada evento puede **avisar por mail** el mismo día o 1, 2, 3, 5, 7, 15 o 30 días antes, a uno o varios mails. El servidor revisa cada 15 minutos (desde las 7 de la mañana), manda un solo mail por fecha y no avisa los pagos ya pagados. La cuenta que manda los mails se carga en **Configuración → Mail** (con paso a paso para Gmail y botón «Mandar mail de prueba»); la contraseña queda solo en el servidor. Nueva dependencia: nodemailer. Migración aditiva: columnas de repetición/aviso y tabla `ocurrencias_evento`.
- **Pagos** (FB-296): un evento puede llevar **importe** (en $ o US$): queda como **pago pendiente** (violeta) hasta que se toca «Marcar pagado» (verde, tachado). En cada día de la grilla se ve cuánto hay por pagar, al elegir el día dice «Por pagar este día» y arriba «Por pagar en el mes». Un pago sin pagar cuya fecha ya pasó queda en rojo. Las facturas de flete que vencen también suman su importe (flete + otros).
- Permiso nuevo «Calendario» (ver, crear, editar, anular): lo tienen Administración, Campo, Logística y Mantenimiento (ver, crear y editar) y Consulta (ver). Migraciones aditivas: tabla de eventos e importe / moneda / pagado.

## v0.73.2 — Rentabilidad de flota: resultado e indicadores destacados en el PDF y el Excel (2026-11-26)
- **PDF y Excel del estado de resultados de la flota** (FB-294): el **resultado operativo (EBIT)** y el **resultado después de generales** salen en negrita, con fondo verde y una línea arriba; **INDICADORES** sale como título de bloque (fondo verde, con un espacio antes). Las secciones (A–D) y los totales, en negrita. En el Excel, esas filas en negrita con fondo verde claro.
- **PDF del estado de resultados con una hoja por camión** (FB-294): al tocar «PDF», la primera hoja es el estado de resultados total (la flota o todos los tractores) y después el mismo cuadro para **cada camión** (o acoplado / conjunto, según lo elegido), una hoja por cada uno, con su dominio y el chofer (o los choferes) que hicieron viajes con ese equipo en el rango de fechas en el encabezado. Si ya se eligió un camión, sale solo ese.

## v0.73.1 — Corrección: el pase de los contratos no corría en el servidor (2026-11-26)
- **Corrección** (FB-293): al actualizar a la 0.72/0.73, el pase que guarda cómo estaba aplicado cada egreso a los contratos falló en el servidor («Cannot find module '@/generated/prisma/client'»): a la imagen le faltaba `tsconfig.json`, que el arranque necesita. Mientras tanto los contratos se veían sin entregas aplicadas (no se perdió ningún dato). Ahora la imagen lo incluye y el pase corre en el próximo arranque (solo para los egresos que todavía no tienen aplicaciones); después se vuelve a valorizar la cosecha.

## v0.73.0 — Parte diario: encargado general de todos los campos (2026-11-26)
- **Encargado general** (FB-292): permiso nuevo «Parte diario de hacienda de todos los campos (encargado general)». Quien lo tiene ve y manda el parte (y avisa traslados) de **todos los campos ganaderos**; sus campos asignados aparecen primero. Los demás encargados siguen viendo y cargando **solo los campos que tienen asignados**.
- Al actualizar, una sola vez, el permiso se le da al usuario «ENCARGADOCAMPO» (por nombre o por email). Después se maneja desde Usuarios → (el usuario) → Permisos → Ganadería. No lo tiene ningún rol de entrada (salvo Administrador).

## v0.72.0 — Egresos y liquidaciones independientes: los egresos se aplican a mano (2026-11-26)
- **Los egresos ya no se aplican solos a los contratos** (FB-289): un egreso sin N° de contrato queda **pendiente de aplicar**. En Planta → Contratos de venta hay una lista nueva, **«Egresos pendientes de aplicar»**, con lo pendiente de cada egreso y, para aplicarlo, el contrato (del mismo cereal, con saldo; primero los del mismo comprador) y las toneladas (vacío = todo lo pendiente, hasta el saldo del contrato). Se puede aplicar un egreso por partes a varios contratos.
- Si el egreso se carga con N° de contrato (y el del excedente), se aplica a ese contrato hasta su saldo; lo que no entra queda pendiente (antes se aplicaba solo a otro contrato).
- En la ficha del contrato, cada entrega tiene **«Quitar»**: el egreso vuelve a quedar pendiente. Si se anula un contrato, sus entregas quedan pendientes (antes pasaban solas al siguiente).
- **Las liquidaciones del comprador no dependen de las entregas**: se puede liquidar un contrato sin egresos aplicados.
- **Lo ya cargado no cambia**: al actualizar, una sola vez, se guarda cómo estaba aplicado cada egreso (con sus toneladas, aunque un egreso estuviera repartido en varios contratos), así los saldos de los contratos quedan iguales. Queda registrado en la auditoría («Pase aplicacion manual»).
- **Resumen por comprador y cereal** (FB-290), arriba en Contratos de venta, en toneladas y en este orden: pactado, **entregado** (todos los egresos propios a ese comprador), **pendiente de entregar** (lo que les falta a los contratos), **aplicado a contrato**, **pendiente de aplicar**, **liquidado** (t y, debajo, $ bruto) y **pendiente de liquidar** (entregado − liquidado), con total por cereal. Lo pendiente de aplicar se cuenta en el comprador cargado en el egreso («Sin comprador cargado» si no tiene).
- **Valorización de la cosecha** (FB-291): lo liquidado, al precio de la liquidación; lo entregado aplicado a un contrato con precio, a lo fijado; **lo entregado sin liquidar y sin precio** (pendiente de aplicar a un contrato, o aplicado a un contrato «a fijar») al **precio promedio ponderado de los contratos del cereal** (lo fijado, pesado por las toneladas). Lo que no se entregó sigue como antes (lo fijado o la cotización). En Producción se ve «Entregado sin liquidar: precio promedio ponderado de los contratos».
- Migración aditiva: tabla nueva de aplicaciones (egreso → contrato → toneladas).

## v0.71.0 — Quién está conectado y aviso de actualización (2026-11-25)
- **Conectados ahora** (FB-286): arriba de Auditoría, la lista de quién tiene el sistema abierto (en los últimos 2 minutos): usuario, rol, cuándo ingresó, última actividad y dispositivo (navegador / sistema, y cuántas sesiones si está en más de uno).
- **Avisar que se va a actualizar el sistema** (quien tenga Configuración → configurar): se elige en cuántos minutos (1 a 30) y el mensaje. A todos los que tengan el sistema abierto les aparece un cartel arriba con la cuenta regresiva para que guarden lo que están haciendo. Si se deja marcado «Cerrar las sesiones a esa hora», al llegar a cero se les cierra la sesión y ven «el sistema se está actualizando, volvé a ingresar en unos minutos»; a quien avisó no se le cierra. Se puede cancelar el aviso. Queda en la auditoría.
- **«Gastos» en la caja** (FB-288): en «Sacar plata» las opciones quedan **Adelanto a un chofer** (va a la cuenta corriente del chofer), **Gastos** y **Otro gasto (oficina)**. En «Gastos» se elige el tipo: **Peaje**, **Playa** u **Otro**. Si es **Playa**, se escribe el CTG y muestra el viaje con su dominio (camión + acoplado), chofer y recorrido; el gasto queda en el camión de ese viaje y vinculado al viaje. Si es Peaje u Otro, se elige el dominio (equipo) y, si se quiere, el chofer. Siempre queda como **gasto del equipo** (resultado de camiones) y **no toca la cuenta del chofer**. Categoría nueva «Playa» en los gastos de flota.
- Migraciones aditivas: última actividad de cada sesión, tabla de avisos de actualización y la categoría de gasto «Playa».

## v0.70.1 — Corrección: alta de cuentas de caja sin saldo inicial (2026-11-25)
- **Corrección** (FB-287): al dar de alta una cuenta de caja o banco con el «Saldo inicial» vacío aparecía «Algo salió mal al mostrar esta pantalla». Ahora vacío = saldo 0. Lo mismo con el «Orden» de las categorías de gasto de flota (vacío = 100).

## v0.70.0 — Conexión con ARCA para traer la carta de porte por CTG (2026-11-25)
- **Configuración → ARCA** (FB-285): por cada razón social con CUIT (Campo Fértil SRL, Jorge Neifer…) se genera el pedido de certificado, se descarga para subirlo en ARCA, se sube el certificado que devuelve ARCA y se prueba la conexión. La pantalla tiene el paso a paso. La clave privada queda solo en el servidor (carpeta de archivos), nunca en GitHub ni en la base.
- **«Traer de ARCA»** en Planta → Ingreso (para los directos del campo al comprador) y en Planta → Egreso: con el CTG consulta la carta de porte en ARCA y completa lo que está vacío: fecha, cereal, titular / productor, comprador, kilos declarados (bruto − tara de origen), kilos descargados (cuando el comprador confirmó la descarga), transporte, chofer, patentes, destino, km y N° de carta de porte. Lo que ya estaba cargado no se pisa: se muestran las diferencias. También muestra el estado en ARCA (activa, confirmada, anulada…) y avisa si el titular o el comprador no están cargados como clientes con ese CUIT.
- Se consulta con la razón social predeterminada y, si ARCA no la devuelve, con las demás que estén conectadas. Es solo consulta: el sistema no emite ni modifica cartas de porte.
- Sin migraciones ni dependencias nuevas.

## v0.69.0 — Caja de la oficina con egresos imputados (2026-11-25)
- **Cuenta corriente de la caja** (FB-282): en Tesorería → la caja (o cualquier cuenta), además del extracto con saldo, hay dos cuadros: **Sacar plata** e **Ingresar plata**.
- **Sacar plata imputándola en el mismo paso**: se elige a qué va: **Adelanto a un chofer** (queda como adelanto en la cuenta corriente del chofer, para descontarlo en su orden de pago), **Gasto de un equipo** (queda como gasto del camión o equipo, con tipo de gasto, proveedor y factura opcionales; suma al resultado de camiones) u **Otro gasto** (categoría y centro de costo, como siempre).
- **Ingresar plata**: desde otra caja o banco (transferencia) o como otro ingreso (ej. reposición).
- **Anulaciones vinculadas**: anular el movimiento de la caja anula el adelanto o el gasto; anular el adelanto anula el movimiento de la caja. Un adelanto ya descontado en una liquidación u orden de pago no se puede anular desde la caja.
- **Caja y bancos vuelve al menú** (Finanzas → Caja y bancos): estaba deshabilitado desde FB-082; el resto de Finanzas (facturación, cobranzas, facturas y pagos de proveedores, cuentas corrientes) sigue deshabilitado.
- **Asociar adelantos ya cargados a la caja** (FB-283, solo Administrador): en la caja, «Asociar adelantos ya cargados» lista los adelantos que todavía no salieron de ninguna caja desde una fecha (por defecto, los últimos 30 días); se marcan los que correspondían a esa caja y cada uno sale de la caja con su propia fecha e importe. El adelanto no cambia (sigue en la cuenta corriente del chofer). Anular ese movimiento en la caja solo lo desasocia. Para cargar la plata que entró antes, «Ingresar plata» acepta cualquier fecha. Permiso nuevo «Caja y bancos → Configurar», que se da solo al rol Administrador.
- **Cotizaciones del inicio en dólares** (FB-284): debajo de cada precio de pizarra (soja, maíz, trigo, girasol, sorgo) y del novillo aparece su valor en dólares (US$/t y US$/kg), al dólar divisa venta BNA del día de esa cotización (o el último anterior; si no hay divisa, el billete). Pasando el mouse se ve qué dólar se usó.
- Migraciones aditivas (tres columnas nuevas en los movimientos de tesorería).

## v0.68.0 — El ingreso sale de la liquidación del comprador (2026-11-24)
- **Liquidación del comprador con lo liquidado** (FB-280): en la ficha del contrato, la liquidación ahora tiene **toneladas liquidadas, precio por tonelada, moneda (US$ o $) y cotización** (vacía = dólar divisa venta del día de la liquidación). Se ve el bruto en pesos en la ficha y en Planta → Liquidaciones del comprador. Se puede cargar solo lo liquidado, solo gastos, o las dos cosas.
- **Ingreso de la cosecha**: en cada contrato, las toneladas de la cosecha se valorizan primero con lo **liquidado** (a su precio); si todavía no hay liquidación, con lo **entregado** (egresos aplicados al contrato) valorizado con sus fijaciones; lo que queda, con lo fijado o, a fijar / sin contrato, a la cotización del día de la cosecha (como hasta ahora). Se recalcula solo al guardar o anular una liquidación o un egreso. En Producción se ve de dónde sale cada precio («Liquidación del contrato…», «Entregado al contrato…»).
- **Ingreso por los kilos aplicados** (FB-281): el ingreso de lo liquidado y lo entregado es **kg aplicados por el comprador × precio**. Como la cosecha está en las toneladas que salen de la planta (kg con merma = kg netos del egreso), esas toneladas se consumen enteras con el precio ajustado (aplicados / netos): así lo entregado vale exactamente lo aplicado × precio y la diferencia de kilos no suma ingreso ni queda valorizada aparte.
- **Valorización parcial** (FB-281): si una parte de la cosecha no tiene precio (ej. colza a fijar sin cotización), lo demás igual se valoriza; la parte sin precio queda marcada «sin precio» y aparece en «Datos que faltan». Antes la cosecha entera quedaba en $ 0.

## v0.67.4 — Fletes de planta en los costos directos (2026-11-24)
- **Fletes de ingreso y egreso de planta** (FB-279): en el Estado de resultados agrícola, el renglón «Fletes» (costos directos) ahora suma también:
  - el **viaje que trajo el cereal propio a la planta** (el del ingreso a planta), en la siembra de ese campo / lote, a la tarifa del viaje (camión propio) o lo pagado al fletero;
  - el **flete de los egresos de planta** del cereal propio que paga la empresa (neto sin IVA + otros), en la campaña de la fecha del egreso, repartido entre las siembras de ese cereal según las toneladas cosechadas (o las ha, si todavía no hay cosecha). Si no hay siembras de ese cereal en la campaña, queda en «Sin imputar».

## v0.67.3 — Indicadores en un cuadro aparte (2026-11-24)
- **Estado de resultados agrícola** (FB-278): los indicadores (ingreso, costo y resultado por ha, rendimiento, costo por t, precios, margen, punto de equilibrio y toneladas) salen de la tabla del estado y quedan en un cuadro propio, «Indicadores», abajo, con las mismas columnas (cereal, campo, campaña…).

## v0.67.2 — Estado de resultados consolidado por cereal (2026-11-23)
- **Consolidado por cereal** (FB-277): la tabla del Estado de resultados agrícola (pestaña Consolidado) muestra **una columna por cereal** y el **Total**, con sus indicadores. Lo que es del campo entero (arrendamiento de ha sin usar, gastos de la campaña, labores sin lote) se reparte entre los cereales de ese campo por ha sembradas. Cada importe abre sus movimientos filtrados por ese cereal. También en el Excel y el PDF.

## v0.67.1 — Rendimientos en pesos o dólares (2026-11-23)
- **Rendimientos y resultados** (FB-276): botones «Ver en: $ Pesos / US$ Dólares». En dólares, todo (insumos, labores, maquinaria, gastos, transporte, ingreso, costo/ha, costo/t y margen, por lote, cultivo y campo) se pasa con el dólar de la fecha de cada movimiento; lo cargado con dólar divisa (servicio por ha, insumos a mano, gastos en US$) usa ese importe en dólares. Si falta el dólar de alguna fecha, avisa.

## v0.67.0 — Gastos agrícolas: moneda, ciclo y varios cultivos (2026-11-23)
- **Moneda del gasto** (FB-274): el importe se carga en **$ o US$**. En dólares aparece la **cotización** (dólar divisa venta del día del gasto, o el último anterior; se puede cambiar) y se reparte en pesos. En el listado y la ficha se ve el importe en dólares y el dólar usado; el estado de resultados en dólares usa ese importe.
- **Campaña = ciclo y varios cultivos** (FB-275): la campaña se elige como **2026/2027** y se **tildan los cultivos** entre los que se reparte (sin tildar ninguno, todos los de la campaña). Los gastos ya cargados quedan con el ciclo y el cultivo de su campaña. El listado de gastos filtra por ciclo.
- **Razón social** (FB-275): se propone sola según a nombre de quién están los campos (contrato agrícola o de campo entero), y se puede cambiar a mano.
- La distribución (método y campo) queda igual. Migraciones aditivas.

## v0.66.0 — Labor: insumos de stock o manuales · servicio propio o de tercero · gastos globales (2026-11-23)
- **Insumos de la labor** (FB-272): por cada insumo se elige **«Del stock»** (insumo, depósito y cantidad aplicada: se descuenta del depósito al valor al que está valorizado, que se muestra con el total) o **«Ingreso manual»** (insumo, tipo, cantidad, unidad, **valor por unidad**, moneda US$ o $ y fecha de compra: el total se pasa a pesos o dólares con el dólar divisa de esa fecha; no toca el stock).
- **Servicio** (FB-272): se elige **Propio** (equipo, operador, horas y litros; el costo queda **pendiente** hasta que esté el costo de la maquinaria propia) o **Tercero** (contratista, valor por ha, moneda y **cotización**: trae sola el dólar divisa venta del día de la labor —o el último anterior— y se puede cambiar). Se ve la cuenta en US$ y en pesos.
- **Labores → pestaña «Gastos globales y manuales»** (FB-273): para cargar los gastos de la campaña que no son de una labor: globales (sin campo, se reparten con el criterio elegido) o de un campo. Son los mismos que en Estado de resultados → Configuración.
- **Insumos cargados a mano** (FB-271): igual que el servicio, cada insumo se carga con su **valor** en **US$/ha, $/ha, US$ total o $ total** y la **fecha de compra**. Al guardar se usa el dólar divisa de esa fecha para pasarlo a pesos (o a dólares). Mientras se escribe se ve la cuenta (ha × valor). En la ficha de la labor: valor, fecha de compra, dólar usado, US$ y pesos; el estado de resultados en dólares usa ese importe. Migración aditiva.

## v0.65.0 — Labor por valor/ha en pesos o dólares (2026-11-23)
- **Servicio de la labor por valor/ha** (FB-270): en Nueva labor, «Valor por ha del servicio» en **US$/ha o $/ha** y la **fecha de compra**. Al guardar se multiplica por las hectáreas y se usa el **dólar divisa** (BNA) de esa fecha (o el último anterior) para pasarlo a pesos si es en dólares, o a dólares si es en pesos. Si no hay dólar divisa cargado a esa fecha, avisa. Se sigue pudiendo cargar el costo total en pesos. En la ficha se ve la cuenta (ha × valor, fecha de compra y dólar usado) y el estado de resultados en dólares usa ese mismo importe. Migración aditiva.
- **Hectáreas de la labor** (FB-269): al elegir la campaña y el campo (sin lote), se proponen las **ha sembradas de ese cultivo en ese campo** (la suma de sus lotes sembrados en la campaña), no la superficie total del campo. Con lote, las sembradas de ese lote. Si el campo no tiene siembras en la campaña, la superficie del campo.

## v0.64.0 — Labor: insumos a mano · campos y cultivo de la campaña (2026-11-23)
- **Insumos de la labor a mano** (FB-268): en Nueva labor, «Insumos usados (carga manual)»: insumo, tipo (semilla, fertilizante, herbicida / fitosanitario, otro), cantidad, unidad e importe total. **No descuenta nada del stock** ni toca Compras: solo suma al costo de la labor (y al estado de resultados, en la línea de su tipo). El bloque «Insumos del depósito» queda plegado para cuando el stock esté armado. Migración aditiva (tabla nueva).
- Al cargar una labor, si el lote no tiene superficie cargada ya no se borran las hectáreas propuestas.
- **Nueva labor** (FB-266): primero se elige la campaña y en «Campo» aparecen **solo los campos que tienen siembras de esa campaña** (ese cultivo). Si se cambia la campaña y el campo elegido no corresponde, se borra. Si la campaña todavía no tiene siembras, se muestran todos los campos.
- **El cultivo va con la campaña** (FB-267): si la campaña es de un cultivo (ej. «Colza 2026/2027»), ya no se elige «Siembra / cultivo»: se muestra el cultivo de la campaña y, al elegir el lote, la labor queda sola en ese cultivo. Sin lote («todo el campo»), el costo se **reparte por ha entre los lotes sembrados** de ese campo en la campaña; si no hay ninguno sembrado, queda en el campo. Estas labores ahora **cuentan en el Estado de resultados agrícola** (antes las labores sin cultivo no entraban).

## v0.63.2 — Liquidaciones del comprador en el menú (2026-11-23)
- **Planta → Liquidaciones del comprador** (FB-265): todas las liquidaciones de todos los contratos en una tabla, con una columna por gasto (secada, zarandeo, comisiones, laboratorio, flete, otros) y el total en pesos (los de dólares con el dólar de la fecha). Filtros por fecha, cereal, comprador y anuladas; tildar y sumar, columnas y vistas guardadas. «+ Cargar liquidación» lleva a la ficha del contrato elegido con el formulario abierto.

## v0.63.1 — Cotizaciones del inicio por grupo · labor por campo (2026-11-23)
- **Franja de cotizaciones del inicio** (FB-263): más grande y separada en tres tarjetas: **Dólar** (billete y divisa), **Pizarra Rosario** (solo los cereales con pizarra; los precios cargados a mano ya no se muestran acá) y **Novillo** (índice del mes y del día).
- **Índice del novillo**: muestra el del **último mes cerrado** (hoy, el del 31/10), no el del mes en curso. El del día sigue igual.
- **Labor por campo** (FB-264): al cargar una labor, el **campo** es obligatorio y el **lote** opcional (la lista de lotes muestra solo los del campo elegido). Si se elige el cultivo, la labor queda en su lote. Sin lote, en el listado figura «Todo el campo». Las labores ya cargadas quedan con el campo de su lote (migración aditiva).

## v0.63.0 — Estado de resultados agrícola completo (2026-11-23)
- **Estado de resultados agrícola** (FB-262): rehecho por **A. Ingresos · B. Costos directos · C. Costos indirectos · Resultado operativo**, por **empresa, campo, campaña, cultivo y lote**, con cada importe abriendo sus movimientos (con enlace al origen). Filtros por campañas (varias a la vez), campo, cultivo, lote, tipo de gasto, comercialización, moneda y razón social. Exporta a **Excel y PDF**. Explicación completa en `docs/resultado-agricola.md`.
- **Ingreso = valor de la producción**: lo que entró en contratos con precio fijado, a ese precio; lo a fijar o sin contrato, a la cotización del día de la cosecha.
- **Costos nuevos en el resultado**: fletes de cosecha (camión propio a la tarifa del viaje; de tercero, lo pagado al fletero), gastos que cobra el comprador (liquidaciones, por las t de cada cosecha), labor de siembra y de cosecha por separado, seguros, impuestos, administración, mantenimiento y otros ingresos (servicios, seguros, compensaciones).
- **Producción y comercialización**: toneladas, rendimiento, valor y de dónde sale cada precio; vendido vs. a fijar vs. sin vender; precio ponderado, diferencia contra la cotización de cosecha, gastos y neto de comercialización.
- **Indicadores**: ingreso, costo y resultado por ha, rendimiento, costo por t, precio promedio y de venta, margen, punto de equilibrio (rinde y precio), t vendidas y pendientes; «no disponible» si falta un dato. **Gráficos** por campaña, campo y cultivo.
- **Gastos de la campaña sin campo**: se elige cómo repartirlos (ha sembradas, ha totales, cantidad de lotes, % manual o sin repartir). Lo no imputado se ve en «Sin imputar». Los ya cargados siguen por ha sembradas.
- **Cierre de campañas**: guarda el resultado; lo que cambie después aparece como «ajuste posterior al cierre». Reabrir pide motivo (auditado). Permiso nuevo «Estado de resultados agrícola · configurar».

## v0.62.3 — Sin «por viaje» · liquidaciones del comprador (2026-11-23)
- **Liquidaciones del comprador** (FB-261): en la ficha del contrato, «Cargar liquidación del comprador» (fecha, N°, observaciones) con el importe de cada gasto en pesos o dólares: secada / humedad, zarandeo / merma, comisión y paritaria, comisión de planta, honorarios de laboratorio, flete y otros. Se ven en la ficha (se anulan con motivo) y el contrato muestra el **neto** (valor de lo entregado menos los gastos del comprador, los de dólares con el dólar de la fecha de la liquidación). Los importes con punto de miles («80.000») se leen bien.
- **Se sacó «Rentabilidad por viaje»** (FB-260) de la Rentabilidad de flota (pantalla, Excel y PDF). Quedan Estado de resultados, Comparativo de flota y Evolución mensual; un enlace viejo a «por viaje» abre el Estado de resultados.

## v0.62.2 — Egresos: tildar y sumar · resumen de contratos · cancelar saldo (2026-11-23)
- **Resumen de contratos por cereal** (FB-258): columnas en este orden: Pactado · Fijado · Entregado · Entregado sin contrato · **Total entregado** · **Precio ponderado** (US$/t: promedio de las fijaciones pesado por las toneladas fijadas) · Saldo a entregar.
- **Cancelar el saldo de un contrato** (FB-259): en la ficha del contrato, «Cancelar saldo» (con motivo): el contrato queda con lo entregado, lo que faltaba ya no se espera, no recibe más entregas ni figura como pendiente en el egreso; estado «Saldo cancelado». «Reabrir saldo» lo deshace. Auditado.
- **Tildar y sumar** (FB-257): la tabla de Planta → Egresos tiene una casilla en cada renglón (y una arriba para tildar todos); abajo aparece «Seleccionados: N» con la suma de kg netos, descargados, aplicados, declarados y flete. Además, como en Ingresos: «Columnas» (agregar: se entrega a, romaneo, patente, kg declarados, humedad, observaciones), orden por cualquier columna, vistas guardadas y fila de totales.

## v0.62.1 — Entregas aplicadas a cada fijación (2026-11-22)
- **Rentabilidad de flota más corta** (FB-255): se sacaron de los indicadores «Viajes sin retorno», «Retornos cargados / parciales / vacíos», «Días disponibles», «Días trabajando», «Días parados» (y sus motivos) y «Disponible sin viaje». Quedan km, ingreso/costo/resultado por km, % km cargados y vacíos, litros cada 100 km, costo de mantenimiento por km y viajes.
- **Egreso: a quién se entrega y contratos pendientes** (FB-256): campo nuevo «Se le entrega a (comprador)». «Contrato de venta» es una lista con los contratos **pendientes de cumplir** de ese cereal (y del comprador, si se eligió), con lo que les **falta entregar**; al elegir el contrato se completa el comprador. Al guardar, si las toneladas del egreso pasan lo que le queda al contrato, pregunta **a qué contrato van las que sobran** (o que se apliquen solas); queda anotado en el egreso.
- **Menú: Costos arriba** (FB-254): el grupo Costos (Rentabilidad, Rentabilidad de flota, Resultados agrícolas, Estado de resultados agrícola) pasó arriba de Transporte, después del Dashboard.
- **Cada entrega con su precio** (FB-252): en la ficha del contrato, las entregas se asocian a las fijaciones en orden: la primera entrega a la primera fijación y, cuando esa se completa, a la siguiente (si una entrega cae entre dos, se ve partida). Columnas nuevas «Fijación (precio)» e «Importe»; lo que pasa de lo fijado figura «a fijar». En la tabla de fijaciones, cuánto de cada una ya se **entregó** y cuánto **falta entregar**.

## v0.62.0 — Stock de hacienda por campo (2026-11-22)
- **Egreso con N° de contrato** (FB-251): si el egreso tiene cargado el N° de contrato de venta (no importan guiones, espacios ni ceros adelante), va a ese contrato; si se completa, lo que sobra se aplica solo. El campo «Contrato de venta (N°)» del egreso sugiere los contratos de ese cereal. La ficha del egreso dice si fue por el N° cargado o se aplicó solo.
- **Entregas primero a lo fijado** (FB-250): los kilos entregados (y la cosecha al valorizarla) se aplican primero a las toneladas con precio fijado de todos los contratos, del más viejo al más nuevo; cuando no queda nada fijado, a lo que está a fijar, desde el primer contrato con saldo y así sucesivamente.
- **Contratos de venta: precio fijo o a fijar** (FB-249): al cargar o editar un contrato se elige «¿El precio es a fijar?». **Sí**: como hasta ahora, el precio se fija después en la ficha (todo junto o por partes). **No**: se carga ahí mismo el precio por tonelada (dólares o pesos) y queda fijo para todas las toneladas; para cambiarlo se edita el contrato. Los contratos ya cargados quedan «a fijar».
- **Stock de hacienda** (FB-247): nuevo Ganadería → **Stock de hacienda**. Cuántos animales hay en cada campo por categoría (vaca, toro, ternero, ternera, novillo, novillito, vaquillita, vaquilla, torito tej), calculado desde el **stock inicial** (lo carga la oficina) con los partes del encargado (+ nacidos, − muertos, − faltan), las **compras**, **ventas** y **traslados entre campos** (los carga la oficina; se anulan con motivo, no se borran).
- **El encargado cuenta**: en el parte del celular, botón «🐮🔢 CONTÉ LOS ANIMALES» con cada categoría (arranca con lo que calcula el sistema; los nacidos los suma en ternero o ternera). No hace falta todos los días.
- **Control**: se compara el total contado con el calculado. Que pasen animales de una categoría a otra está bien (ej. 5 vaquillitas → 3 vaquillitas y 2 vaquillas); si el total no da (ej. 5 vaquillitas y 3 vaquillas), queda en rojo y aparece en **Alertas** hasta que la oficina toca «Ya lo revisé». El conteo pasa a ser la nueva base.
- **Cómo fue cambiando**: por campo, cada movimiento, parte y conteo con el stock calculado, lo contado y la diferencia. Las correcciones del parte también muestran los cambios del conteo.
- **Pantalla del encargado en dos pasos** (FB-248): **1) ¿Cuántos hay?** con la lista completa de categorías (arranca con lo que calcula el sistema), siempre. **2) Preguntas con SÍ / NO**: ¿Nacieron? (si es SÍ, ternero / ternera), ¿Murieron?, ¿Hay enfermos? y ¿Vacunaron? (si es SÍ, la lista completa). No se puede mandar hasta contestar todo. **«Faltan» se sacó** (en la oficina solo se ve si hay partes viejos con faltantes). Los nacidos suman a ternero o ternera en el stock.
- El aviso de traslado del encargado («🚚 Llevé animales a otro campo») quedó armado pero oculto: se habilita con el parámetro HACIENDA_TRASLADO_ENCARGADO = 1.

## v0.61.2 — Qué se cambió en un parte de hacienda (2026-11-20)
- **Correcciones del parte** (FB-246): en Ganadería → Partes diarios de hacienda, columna «Cambios»: si el parte se volvió a mandar, aparece «✏️ Corregido N veces» y al tocarlo se ve cada corrección con la fecha y hora, quién la hizo y qué cambió (ej. «Murieron · vaca: 1 → 2», «Otra cosa: “—” → “Se cortó el alambre”»). También se ve la hora en que se mandó el parte.
## v0.61.1 — Encargado de campo: le aparecen sus campos (2026-11-20)
- **Campos del encargado** (FB-245): un campo con encargado asignado le aparece al encargado para mandar el parte aunque no tenga el ganado cargado en «Lotes con ganadería» (antes no le aparecía). También entra en el informe por campo y en las alertas. Los campos sin encargado siguen apareciendo solo si tienen ganado cargado.

## v0.61.0 — Contratos de venta de cereal (2026-11-20)
- **Contratos de venta** (FB-232): nuevo Planta → Contratos de venta. Cada contrato tiene número, fecha, cereal, comprador, quién vende (razón social), toneladas pactadas, plazo de entrega, destino, corredor y observaciones.
- **Las entregas se aplican solas**: cada egreso propio (de Campo Fértil, también los directos) se aplica al contrato más viejo de su cereal que tenga saldo; si lo completa, el resto pasa al siguiente (un egreso puede quedar repartido entre dos contratos). Lo que no entra en ningún contrato queda «sin contrato». Se cuentan los kg aplicados en destino; si todavía no están, los descargados; si no, los netos. Anular un contrato pasa sus entregas al siguiente.
- **Pactado vs. entregado**: por contrato y por cereal (pactado, entregado, saldo a entregar, fijado y entregado sin contrato), con estado Vigente, Cumplido o Vencido con saldo.
- **Precio a fijar**: en la ficha del contrato se agregan fijaciones (fecha, toneladas, precio por tonelada en dólares o pesos), antes o después de entregar, sin pasar lo pactado. Lo entregado se valoriza con lo fijado y lo entregado sin fijar se estima con la cotización de hoy del cereal (pizarra o precio manual).
- En Egresos, columna «Contrato de venta» (y en la ficha del egreso) con el contrato al que se aplicó.
- **La cosecha se valoriza con los contratos**: por cereal, las cosechas (por fecha) van llenando los contratos del más viejo al más nuevo y cada tonelada toma el precio fijado del contrato (en dólares, con el dólar del día de la fijación). Lo que está a fijar o no tiene contrato se valoriza con la cotización del cereal del día de la cosecha (pizarra o precio manual). En Cosechas, «Cómo se valorizó» muestra el detalle (ej. «10 t contrato A + 30 t sin contrato (cotización)»). Una cosecha con precio cargado a mano queda con ese precio; si se borra el precio, vuelve a calcularse solo. Se recalcula al cambiar contratos, fijaciones, ingresos, cosechas o cotizaciones, y con el botón «↻ Valorizar la cosecha» en Contratos de venta. Los resultados agrícolas, la rentabilidad y el % de cosecha usan ese valor.
- **Parte diario de hacienda del encargado de campo** (FB-239): pantalla para el celular pensada para gente que casi no lee: dibujos grandes y una palabra por renglón (🐮🍼 NACIERON · 🐮💀 MURIERON · 🐮🤒 ENFERMOS · 🐮❓ FALTAN), botones grandes de − y +, un lugar para «otra cosa» (se puede dictar con el micrófono del teclado) y un botón verde «👍 TODO BIEN · MANDAR». Se elige HOY o AYER (si ayer no mandó, se lo recuerda); si lo vuelve a mandar, se corrige. Rol nuevo **Encargado de campo** (al entrar va directo a su parte); en la ficha del campo se elige su **encargado**. En Ganadería → **Partes diarios de hacienda** la oficina ve todos los partes con totales y quién no mandó; en **Alertas** aparece cada campo cuyo encargado no mandó el parte de ayer.
- **Queda solo la Rentabilidad de flota** (FB-244): se quitó «Resultado de camiones» (mostraba lo mismo); quien entra con el enlace viejo va a Rentabilidad de flota. Las **Amortizaciones** y el **Service y cubiertas por km (estimado)** ahora se cargan en Flota → Gastos de flota → **Gasto a mano** (debajo del formulario); la Rentabilidad de flota los sigue tomando igual. Los enlaces de los importadores y de Km por mes van a la Rentabilidad de flota.
- **Rentabilidad de flota** (FB-243): (1) cada concepto del estado de resultados (A. Ingresos, B. Costos variables, C. Costos fijos, D. Depreciación) se **contrae** tocando su título para ver solo el total; botones «Contraer todo (solo totales)» y «Expandir todo» (se recuerda en el navegador). (2) En Ingresos, renglón nuevo **«Movimiento interno»**: los viajes de los clientes marcados como propia empresa (Campo Fértil, Jorge…) y los movimientos internos, a su tarifa (antes no sumaban). Los meses ya cerrados quedan con su foto del cierre. (3) **Gráficos** arriba de la tabla: ingresos y costos por mes, resultado (EBIT) por mes, de dónde vienen los ingresos y en qué se van los costos del período.
- **Informe de hacienda por campo** (FB-242): en Ganadería → Partes diarios de hacienda, arriba el resumen **por campo** del período (encargado, cuántos días mandó parte, último parte, nacidos, muertos, enfermos, faltantes y vacunados con el detalle por categoría); tocando el campo se ve su día por día. **Solo aparecen los campos con parte ganadera** (algún lote con ganado en esas fechas): los demás no aparecen en el informe, en la pantalla del encargado ni en las alertas.
- **Usuarios sin mail** (FB-241): al crear un usuario se puede poner un email **o un nombre de usuario** (ej. «ramon», «ramon.gomez» o su DNI: sin espacios ni acentos, al menos 3 letras o números). Se entra con ese nombre en «Email o usuario» (no importan mayúsculas). Pensado para encargados de campo y choferes que no tienen mail.
- **Parte de hacienda: vacunados y categorías** (FB-240): nuevo renglón 🐮💉 **VACUNADOS**. En MURIERON, ENFERMOS, FALTAN y VACUNADOS, al tocar el renglón se abre la lista de categorías (VACA, TORO, TERNERO, TERNERA, NOVILLO, NOVILLITO, VAQUILLITA, VAQUILLA, TORITO TEJ), cada una con su − y +; el total es la suma. En Partes diarios de hacienda se ve el detalle (ej. «2 vaca · 1 torito tej») y el total de vacunados.
- **Verificaciones de GitHub optimizadas** (FB-238): corren una sola vez por cambio y solo en los PR hacia main (antes corrían dos veces), se cancela la corrida anterior si llega otro cambio, no corren si solo cambió la documentación, la prueba de Docker (la más larga) corre solo si cambia algo de la instalación (Docker, scripts del servidor, migraciones o dependencias) y la de scripts de Windows solo si cambian esos scripts. Se pueden correr a mano desde Actions. Verificación local antes de subir: `npm run verificar` (tipos, migraciones contra el schema, sintaxis de scripts, todas las pruebas y el build).
- **Cotizaciones arriba del inicio** (FB-237): franja con el dólar billete y el dólar divisa (venta Banco Nación), la pizarra de soja, maíz, trigo, girasol y sorgo, el precio manual de los cereales sin pizarra (colza…) y el índice novillo (del mes y del día), cada uno con su fecha y la variación contra el anterior. Tocándola se abren las Cotizaciones.
- **Fechas de cultivos de la misma campaña** (FB-234): un cultivo sin fechas ya no impide ponerle fechas a otro del mismo lote (ej. colza del 18/05/2026 al 03/11/2026 y soja de primera del 20/11/2026 al 15/05/2027). Los cultivos con fechas se controlan entre ellos, los sin fechas entre ellos, y el ganado siempre.
- **Egreso: datos del viaje por CTG / remito** (FB-236): al escribir el CTG o la carta de porte del egreso, busca el viaje con ese número (sin importar guiones, espacios ni ceros adelante) y completa fecha, cereal, kg de salida, kg de llegada, transporte, chofer, patente, destino, localidad y km (y «de quién es» si es mercadería propia). Si después se cambia el número, se reemplaza lo traído; lo escrito a mano no se toca.
- **Egreso: solo los silos con stock** (FB-235): al elegir cereal y de quién es, aparecen solo los silos donde hay stock de ese cereal y dueño (y los que ya tienen kilos en ese egreso).
- **Total abajo en Ingresos a planta**: fila de totales al pie de la tabla (kg declarados, sin merma, merma, con merma, servicios y los importes en U$D), sin contar los anulados.

## v0.60.2 — Precio manual de los cereales sin pizarra (2026-11-20)
- **Precio manual por cereal en Cotizaciones** (FB-231): cada cereal marcado «Es cereal» que no tiene pizarra en Rosario (colza, arroz…) tiene su columna «<cereal> (precio manual)» ($ por tonelada) en Configuración → Cotizaciones, y se carga por fecha en «Cargar a mano». En los contratos a «% de cosecha», si la cosecha de ese cereal no tiene precio propio, se valoriza con ese precio (el último cargado hasta la fecha de valuación).

## v0.60.1 — Cerrar ingresos a planta (2026-11-18)
- **Cerrar ingresos** (FB-230): en Planta → Ingresos se tildan ingresos y «🔒 Cerrar los tildados» (o desde la ficha, «Cerrar ingreso»). Un ingreso cerrado no se puede modificar ni anular, no entra en «Recalcular» ni en «Calcular mermas» (así no vuelve a aparecer el aviso por ellos) y no se le cambian los precios de servicios. Se ve en la columna «Cerrado» y en la ficha (que queda solo para ver). «Reabrir» lo vuelve a habilitar. Auditado.

## v0.60.0 — Sumar renglones elegidos con Ctrl + clic (2026-11-18)
- **Ctrl + clic para sumar** (FB-229): en todas las tablas con «Columnas» (Ingresos y Egresos de planta, Viajes, Adelantos, Liquidaciones, maestros, etc.), Ctrl + clic (Cmd + clic en Mac) sobre los renglones los marca y abajo de la tabla aparece «Seleccionados: N» con la suma de cada columna numérica (ej. kg sin merma, merma y kg con merma de los ingresos elegidos). Otro Ctrl + clic lo desmarca; Esc o «limpiar» borra todo. Ctrl + clic sobre un enlace lo sigue abriendo en otra pestaña.

## v0.59.9 — Viajes pendientes de ingresar a planta (2026-11-18)
- **Viajes pendientes de ingresar** (FB-228): en Planta → Ingresos, un recuadro con cuántos viajes marcados «Ingreso en planta» todavía no tienen su ingreso. Al abrirlo, la lista (fecha, viaje y patente, cereal, origen, chofer o fletero, CTG) con el botón «Cargar ingreso», que abre el ingreso con los datos del viaje.

## v0.59.8 — CTG al cambiar de viaje en el ingreso (2026-11-18)
- **Al cambiar de viaje se actualizan sus datos** (FB-227): en el ingreso a planta, si se elige un viaje y después se cambia por otro, el CTG, los kilos, la localidad y la fecha que había traído el primero se reemplazan por los del nuevo (antes quedaban los del primero). Lo escrito a mano no se toca.

## v0.59.7 — Columnas en Ingresos a planta (2026-11-18)
- **Columnas y orden en Ingresos a planta** (FB-226): la tabla tiene «Columnas» (agregar, sacar y mover, como en Viajes), orden tocando el título de cualquier columna y vistas guardadas. Columnas que se pueden agregar: romaneo, fecha de la CP, localidad, campo, lote, campaña, viaje, transporte / chofer, patente, directo, kg con merma y merma declarados, humedad a la que se dejó, PH, factor, cada servicio en U$D, total U$D, dólar, factura y observaciones.

## v0.59.6 — Pizarra e índice novillo de fechas anteriores (2026-11-18)
- **Pizarra de días anteriores** (FB-223): «Traer cotizaciones de días anteriores» trae la pizarra de soja, maíz, trigo, girasol y sorgo de cada día del rango, desde la consulta de la Cámara Arbitral de la Bolsa de Rosario (si un día no hubo pizarra, el precio estimativo). Lo cargado a mano no se pisa.
- **Índice novillo día a día** (FB-224): además del índice del mes (la fila «Totales» del MAG: el promedio del mes ponderado por cabezas, ej. 4.196,422), se guarda el índice de cada día de remate (columna nueva «Índice novillo del día» en Cotizaciones; los días sin índice, «- *» o «Falta cerrar», no se toman). Los contratos en carne se valúan con el del mes.
- **Mes en curso: se usa el del mes anterior** (FB-225): mientras el mes no terminó, su índice no se guarda como índice del mes (solo sus días); todos los cálculos usan el del mes anterior (ej. hasta fin de noviembre, el de octubre).
- **Índice novillo por mes** (FB-222): el Mercado Agroganadero ahora muestra de entrada solo el día (y sin cerrar da «NAN»); se pide el mes entero con su formulario de fechas. El botón del rango trae el índice de cada mes del rango; la actualización diaria, el del mes anterior y el del mes en curso.

## v0.59.5 — Contratos a «% de cosecha» y valor estimado del campo propio (2026-11-18)
- **Nueva forma de pago del contrato: «% de cosecha»** (FB-219). Se carga el % acordado. El costo de la campaña es **rendimiento del campo (t/ha) × ha contratadas × % acordado × precio del cereal**: el rendimiento sale de las cosechas de la campaña en ese campo (toneladas / ha sembradas, de cada cultivo; con varios cultivos, cada uno según sus hectáreas) y el precio es el cargado en la cosecha o, si no tiene, la pizarra del grano. Mientras no haya cosecha el costo queda en 0 con la aclaración. Los pagos de estos contratos se cargan en pesos y se descuentan de ese total.
- También se puede importar en la planilla de campos con la forma «% de cosecha».
- **Campo ganadero sin ingeniero agrónomo** (FB-221): si todos los contratos activos de un campo son de ganadería, la ficha ya no avisa que falta el ingeniero agrónomo (tampoco en el listado ni en la planilla de carga).
- **Campo propio: solo uso y valor estimado** (FB-220): en la ficha de un campo propio, el recuadro «Valor estimado del campo» pide solo el uso, la forma y el valor estimado (sin arrendador, hectáreas, razón social, contrato, fechas ni observaciones), y la tabla muestra solo uso, ha, valor estimado y costo.

## v0.59.4 — Viajes pendientes aparte y Rto / CTG en la liquidación (2026-11-18)
- **Apartado «Viajes pendientes de completar»** (FB-217): en el Tablero de transporte, un recuadro propio con todos los viajes en curso a los que les falta algún dato (también los de fleteros): fecha, viaje (y patente), chofer o fletero, origen, destino, qué falta y el botón «Completar». En la tabla de camiones queda solo la marca «Pendiente de completar», que lleva al apartado.
- **Rto / CTG en la liquidación** (FB-218): columna nueva en la pantalla de la liquidación y en su PDF.

## v0.59.3 — Botón «Recalcular» en el ingreso a planta (2026-11-17)
- **«↻ Recalcular»** (FB-216): fijo arriba del recuadro «Medido por la planta». Vuelve a calcular la merma (según el cereal) y los kg con merma con los kilos y las humedades cargados en ese momento, aunque la merma estuviera escrita a mano; desde ahí, si se cambia la humedad o los kilos, se sigue recalculando sola. Se guarda con «Guardar ingreso».

## v0.59.2 — Usar la merma propuesta (2026-11-17)
- **«Usar la propuesta»** (FB-215): en el ingreso a planta, cuando la merma escrita no coincide con la que se propone según el cereal, aparece el botón **«Usar la propuesta (N kg)»**. Al tocarlo pone esa merma y, desde ahí, se recalcula sola mientras se cambian los kilos o las humedades (para ir viendo cómo varía). Se guarda con «Guardar ingreso».

## v0.59.1 — Solo cereales en Planta y puntos de secado hacia arriba (2026-11-17)
- **Solo cereales en Planta** (FB-212): los productos transportados tienen la marca **«Es cereal»** (Configuración → Productos transportados). Solo los cereales aparecen en ingresos, egresos y Mermas por cereal (la broza, el fertilizante, etc. no). Al actualizar se marcan solos los que ya se usaron en planta, los de algún cultivo, los que tienen humedad base y los de nombre de cereal conocido; el resto se tilda o destilda a mano.
- En **Mermas por cereal**, arriba, un botón por cereal para ver solo ese.
- **Merma por humedad: qué se busca en la tabla** (FB-214): se busca la **humedad base del cereal + lo que se secó** (humedad de ingreso − humedad a la que se dejó), y a ese % se le suman manipuleo, volátil y zaranda. Ej. colza: 8,5 + (19,4 − 11,9) = 16,0 → 8,70 % + 0,10 % = 8,80 % → con 30.580 kg, 2.691 kg de merma (27.889 kg con merma). Si no se cargó a cuánto se secó, se busca la humedad de ingreso. En el ingreso se ve en qué humedad se buscó. En Mermas por cereal aparece el aviso para recalcular los ingresos ya cargados con esta regla.
- **Puntos de secado siempre hacia arriba** (FB-213): 1,1 → 2; 1,5 → 2; 3,6 → 4 (3,0 sigue siendo 3). Vale para los ingresos que se cargan o se editan desde ahora.

## v0.59.0 — Fleteros aparte, filtros a gusto de cada usuario y unificar lugares (2026-11-16)
- **Filtros a gusto** (FB-206): en todas las pantallas con filtros hay un botón **«Filtros (n/m)»** para agregar o quitar los filtros que se quieren ver; se guarda para cada usuario. Un filtro quitado deja de aplicarse. En los listados de maestros (clientes, proveedores, fleteros, campos, siembras, cosechas, lugares…) se puede filtrar por **cualquier dato de la ficha** (lista, desde / hasta o «contiene»). En Viajes se suman producto, origen, destino, fletero, propio / tercero e ingreso en planta; en Ingresos a planta, campo, lote, campaña, silo y directo; en Egresos, destino, transporte, contrato, directo y «sin descarga».
- **Mermas por cereal** (FB-208): nueva pantalla Planta → **Mermas por cereal**. Para cada cereal se carga la humedad base, la **tabla de merma por humedad** (humedad % → merma %, se puede pegar de Excel) y los % de **volátil, manipuleo y zaranda**. En el ingreso, la merma que se propone es la suma de esos % sobre los kg sin merma: la de humedad sale de la tabla (la fila más alta que no supera la humedad del camión; hasta la humedad base, nada). Abajo del campo se ve el detalle (ej. «humedad 6,9 % + volátil 0,1 % + manipuleo 0,25 % = 7,25 %»). Se sigue pudiendo escribir a mano. Mientras un cereal no tenga su tabla, la de humedad se calcula como antes (kg × puntos / 100). Los puntos de humedad siguen para el secado.
- **Recalcular la merma de los ingresos ya cargados** (FB-209): en Mermas por cereal, cuando hay mermas cargadas, aparece un aviso con cuántos ingresos cambian y la merma total antes → después, por cereal, y el botón para recalcularlos (pide confirmación). Los kg sin merma (balanza) no cambian; se actualizan los kg con merma, el stock y las cosechas. Reemplaza también las mermas escritas a mano. Solo los cereales con mermas cargadas y no anulados.
- **Cuenta corriente del chofer en Excel** (FB-210): botón «Descargar Excel» al lado de «Descargar PDF», con los mismos filtros (fechas, todo o solo lo pendiente). Columnas: fecha, tipo, comprobante, detalle, a favor, en contra, importe y saldo (números, para sumar en Excel).
- **Viajes pendientes de completar en el tablero** (FB-211): en Tablero de transporte, cada viaje en curso al que le falta algún dato muestra «Pendiente de completar» y qué falta (toneladas de origen, descarga, tarifa o CTG / remito); el aviso lleva a editar el viaje. También aparece el viaje anterior del camión que todavía espera la descarga. Arriba de la tabla, cuántos hay en total.
- **Unificar orígenes y destinos** (FB-207): en Orígenes y destinos → «Unificar repetidos», como en Clientes. Los viajes (origen, destino y retorno), tarifas y distancias de los repetidos pasan al que queda; los repetidos quedan dados de baja y su nombre se recuerda (si una planilla o un viaje lo trae, se toma el que quedó).
- **Fleteros** (FB-204): pantalla propia en Transporte → Fleteros, con alta, edición, importación y exportación. No se listan más en Proveedores. Siguen siendo proveedores por dentro: sus facturas, pagos y cuenta corriente se cargan igual.
- En el viaje («Equipo de tercero») el campo Fletero ofrece solo fleteros; el que se crea desde el viaje queda en Fleteros.
- Con el tilde «Es fletero» se pasa uno de Proveedores a Fleteros (o al revés).
- **Viaje nuevo sin esperar la descarga del anterior** (FB-205): si el viaje anterior del equipo o del chofer ya tiene las toneladas de origen y solo le falta la descarga, se puede cargar el siguiente con el mismo equipo y chofer. El anterior sigue «En viaje» hasta que se informe la descarga, y el equipo no queda Disponible mientras tenga otro viaje en curso.
- Al actualizar pasan solos a Fleteros los proveedores con rubro Transporte o Fletero y los que ya figuran como fletero en algún viaje (migración).

## v0.58.1 — Cosechas: encontrar la siembra y traer las que faltan (2026-11-14)
- **Botón «Traer de ingresos a planta»** en Cosechas (FB-203): registra la cosecha de los ingresos propios que todavía no la tienen y lista los que no pudo, con el motivo (sin siembra de ese cereal en el lote, o sin lote).
- La siembra se busca con más flexibilidad: el cultivo puede estar vinculado al cereal o llamarse igual («Colza», «Soja 1ra»); si en la campaña del ingreso no hay, vale la de otra campaña; sin lote, si en el campo hay un solo lote con ese cultivo.

## v0.58.0 — Las cosechas salen de los ingresos a planta (2026-11-14)
- **Cosechas desde planta** (FB-201): cada ingreso a planta **propio** con lote registra solo la cosecha: se toma por **cereal + campo + lote** (la siembra de ese cereal en ese lote; en la campaña del ingreso si la tiene). Fecha, toneladas (con merma) y humedad salen del ingreso y se actualizan al editarlo; si se anula, la cosecha se da de baja. En la cosecha se completa el precio.
- Lo que no pasa por planta se carga como ingreso con el tilde **«directo»**: también genera su cosecha. Por eso en Cosechas ya no hay «+ Nueva cosecha» ni «Importar» (las cargadas antes a mano quedan).
- El **destino** lo da el egreso: la cosecha no lo completa.
- Los ingresos propios que ya estaban cargados generan su cosecha al actualizar (migración).
- **Kg con merma editables** (FB-202): en el ingreso a planta se pueden escribir los kg con merma; la merma pasa a ser la diferencia con los kg sin merma y los puntos de humedad no cambian.
- En la ficha del ingreso se ve el enlace a su cosecha, o un aviso si falta la siembra o el lote. En la ficha de la siembra, «+ Cosecha» pasa a «+ Ingreso a planta».

## v0.57.3 — Traer cotizaciones de días anteriores (2026-11-14)
- **«Traer cotizaciones de días anteriores»** (FB-200): el recuadro de Configuración → Cotizaciones (Desde / Hasta) ahora trae todo: el **dólar divisa** de cada día del rango (histórico del Banco Nación), el **dólar oficial** (con todo su historial), la **pizarra** del día y el **índice novillo** del mes, y muestra el resultado de cada uno. La pizarra y el índice novillo de días o meses anteriores no están en esas páginas: si falta alguno, se carga a mano.

## v0.57.2 — Dólar divisa por rango de fechas (2026-11-14)
- **Traer el dólar divisa de días anteriores** (FB-198): en Configuración → Cotizaciones, el recuadro ahora pide **Desde** y **Hasta** (por defecto, hoy): busca en el histórico del Banco Nación cada día hábil del rango que falte (los ya cargados no se tocan) y dice cuántos trajo. Para un solo día, la misma fecha en las dos. Hasta 6 meses por vez.
- **Histórico del Banco Nación** (FB-199): el banco cambió su buscador (la moneda ahora va como «idMoneda», Dólar U.S.A = 55); el sistema lo pide igual que la página, así vuelve a traer los días anteriores.

## v0.57.1 — Planta: merma de los ingresos ya cargados (2026-11-14)
- **Calcular mermas** (FB-193): en Planta → Ingresos aparece un aviso con el botón **«Calcular mermas»** cuando hay ingresos ya cargados con puntos de humedad y la merma en 0: les calcula la merma por humedad (kg × puntos / 100) y actualiza los kg con merma (y el stock). No toca los que tienen una merma escrita ni los servicios. Queda en la auditoría.
- Al editar un ingreso con la merma en 0, el formulario también propone la merma por humedad.
- **Cotizaciones** (FB-194/195): pasa a **Configuración → Cotizaciones**, con los demás maestros. «Traer de internet ahora» consulta todas las páginas a la vez (antes, una detrás de otra: si alguna no respondía tardaba más de un minuto y no se veía nada), avisa cuando termina y en «Último intento» muestra el motivo exacto de cada una (ej. «no se pudo conectar con www.bna.com.ar (…)»).
- **Dólar divisa de días anteriores** (FB-197): el histórico del Banco Nación ahora completa los días hábiles que falten de las **últimas 6 semanas** (antes, 2). Y en Configuración → Cotizaciones hay un recuadro **«Traer el dólar divisa de un día»**: se elige la fecha (ej. 30/10/2026) y lo busca en el histórico del Banco Nación; si ese día no hubo cotización, trae la del último día anterior. Si el Banco Nación no responde, muestra el motivo y se puede cargar a mano.
- **Stock de cereal en toneladas** (FB-196): la pantalla de stock se muestra en toneladas (3 decimales); en el egreso, lo disponible de cada silo también.

## v0.57.0 — Planta: egresos (2026-11-13)
- **Egresos de planta** (FB-184): nuevo ítem **Planta → Egresos** para registrar cada camión que sale con cereal. Datos del egreso (fecha, cereal, **de quién es el cereal** —Campo Fértil o un tercero en acopio—, romaneo, carta de porte, CTG, contrato, directo), **kilos netos que salen** y de **qué silo(s)** (pueden ser varios; los kg de los silos tienen que sumar los netos; en cada silo se ve cuánto hay de ese cereal y dueño), transporte y destino (transporte, chofer, patente, destino, localidad, remitente comercial, cupo, entregador).
- **En destino** (se completa después): kg **descargados en destino** (desc. puerto), kg **aplicados** (con merma por manipuleo o por factor) y la diferencia, humedad, PH, proteína y **factor** (según el análisis de cada camión).
- **Flete** (cuando lo paga Campo Fértil): km, tarifa por tonelada, neto (tarifa × toneladas descargadas, o netas si todavía no están), IVA, total, otros, N° y vencimiento de la factura. Más adelante se vincula con Transporte.
- **Stock de cereal**: ahora es lo que entró menos lo que salió, por cereal, silo y dueño (con columnas Entró / Salió / Stock). Los egresos directo o anulados no descuentan.
- **Se sacó el dólar BCRA (Com. A 3500)** (FB-192): ya no se descarga ni se usa como respaldo en planta; queda solo el **dólar divisa venta del Banco Nación** (del último día anterior al ingreso, editable). Los valores BCRA que se hayan bajado quedan guardados pero no se usan ni se muestran.
- **Índice novillo automático** (FB-191): las cotizaciones traen solas el **Índice Novillo del mes** del Mercado Agroganadero (el de la fila «Totales», ej. octubre 2026: 4.186,564), guardado con fecha del último día del mes. Se usa para valuar los arrendamientos en kg de carne por ha: un pago se valúa con el último índice mensual (ej. un pago de noviembre, con el de octubre). En Cotizaciones se ve si se pudo traer; si no, se carga a mano (tipo «Índice novillo (MAG, del mes)», con fecha del último día del mes).
- **Ingreso a planta: viajes del día** (FB-190): el campo Viaje ofrece solo los viajes del cereal **de la misma fecha que el ingreso** (marcados «Ingreso en planta»); si no hay ninguno ese día, lo avisa.
- **Ingreso a planta: merma por humedad** (FB-189): la merma se propone sola con los puntos de humedad: kg de descarga − kg × (100 − puntos) / 100, o sea kg × puntos / 100 (ej. 31.800 kg con 4 puntos → 1.272 kg de merma y 30.528 kg con merma). Se puede escribir otra a mano (queda la escrita). Si se guarda vacía, se usa la calculada. Los ingresos ya guardados no cambian.
- **Lotes y cultivos** (FB-188): las fechas de cada cultivo se muestran tal como están cargadas; si no tiene, dice «Sin fecha» (antes mostraba las de la campaña como estimadas). En «Cambiar fechas» se pueden dejar vacías la de inicio y la de fin.
- **Cuenta corriente de choferes** (FB-187): cuando en una orden de pago se paga menos y queda un pendiente, la descripción nombra solo la última liquidación (ej. «Pendiente de la liquidación L-00037 (orden de pago OPC-00011)»), sin el detalle de cada ajuste. Rige para las órdenes nuevas.
- **Contratos de arrendamiento**: en «Imputa a (razón social)» Campo Fértil SRL aparecía dos veces; ahora cada razón social aparece una sola vez (FB-186).
- El **contrato** por ahora es un dato del egreso; el apartado de contratos (control de lo entregado de cada uno) viene después.

## v0.56.1 — Ficha del campo: orden (2026-11-13)
- **Ficha del campo** (FB-185): el botón **«Lotes y cultivos →»** pasa arriba, junto a Desactivar; la sección **«Otros»** (observaciones) va al final, después de los contratos de arrendamiento. Se guarda igual que antes, con el botón Guardar (que queda al final).

## v0.56.0 — Ficha del campo más simple; lotes y cultivos en su propia pantalla (2026-11-13)
- **Costos por campaña sin la lista roja de avisos** (FB-180): el campo sin arrendamiento (o valor estimado) muestra un **⚠ junto a su nombre** (pasando el mouse se ve el detalle) y debajo «Sin arrendamiento cargado: cargalo en la ficha del campo».
- **Formulario del campo** (FB-181): se sacaron **Propietario** y la sección **Contrato** (referencia, inicio y vencimiento): esos datos van en cada contrato de «Contratos de arrendamiento» / «Valor estimado». **Tenencia** (propio / arrendado) pasa a la parte General. El aviso de **contratos por vencer** ahora usa el vencimiento de cada contrato.
- **Lotes y cultivos en su propia pantalla** (FB-182): en la ficha del campo hay un botón **«Lotes y cultivos →»** que abre la pantalla con los lotes, sus cultivos por ciclo, el ganado y las cosechas. En cada cultivo, **«Cambiar fechas»** permite modificar la fecha de **siembra (inicio)** y la de **fin** (cuando libera el lote); el sistema controla que el lote no quede ocupado de más. En la ficha del campo ya no está la tabla de reparto del costo por lote (se ve en Costos por campaña).
- **Tablero de siembra**: en «Dónde está sembrado cada cultivo» se ve solo el campo (sin el detalle de lotes).
- **Listado de campos**: se sacaron los botones Costos por campaña (sigue en el menú), Importar lotes, Importar lotes por campaña y Pasar lotes a otro campo (siguen en el listado de Lotes).

## v0.55.0 — Contratos de arrendamiento por campo y razones sociales (2026-11-12)
- **Varios contratos por campo** (FB-178): en la ficha del campo, la sección **«Contratos de arrendamiento»** reemplaza los datos de arrendamiento del formulario. Cada contrato tiene **arrendador**, **uso** (campo entero, agricultura o ganadería), **hectáreas**, forma (monto por ha en pesos o USD, quintales de grano o kg de carne), valor por ha, referencia y vigencia. Ejemplos: un campo con 3 arrendadores (cada uno con sus ha); un campo con la parte agrícola de un contrato y la ganadera de otro.
- **Cómo se calcula**: cada contrato con sus ha (vacío: todo el campo). «Campo entero» se reparte entre todos los usos, como hasta ahora; «Agricultura», solo entre los cultivos; «Ganadería» va a la ganadería, que se lleva aparte. El sistema controla que entre todos los contratos no se pasen de las ha del campo. Se pueden editar y quitar.
- **Pagos**: si el campo tiene varios contratos, al registrar un pago se elige de cuál es.
- **Razones sociales** (FB-179): nuevo listado en Configuración → **Razones sociales** (Campo Fértil SRL viene cargada como predeterminada; se agregan las demás con su CUIT). Desplegable **«Imputa a»** en cada contrato, en los **gastos agrícolas** y en los **gastos de la campaña** (vacío = Campo Fértil SRL). Filtro **«Razón social»** en Costos por campaña, Estado de resultados agrícola y Ganadería. Transporte, planta y lo demás siguen siendo de Campo Fértil.
- **Lo cargado se conserva**: el arrendamiento que tenía cada campo pasó a ser un contrato «campo entero» a nombre de Campo Fértil SRL, con sus pagos. La planilla de importación de campos sigue igual (completa el contrato si el campo tiene uno solo).

## v0.54.0 — Columnas en una ventana, más fácil de ordenar (2026-11-11)
- **Elegir y ordenar columnas en una ventana** (FB-175), en todas las listas con vistas (Viajes y las demás): a la izquierda las columnas que se muestran, en una sola lista en el orden de la tabla, que se **arrastran** para ordenarlas o se mueven con los botones (al principio, subir, bajar, al final) y se sacan con ✕; a la derecha las demás columnas, con **buscador**, que se agregan con un clic. Los cambios se ven en la tabla al momento; «Listo», Esc o un clic afuera cierran la ventana. El tilde de selección queda siempre primero.
- **Dólar divisa BNA se trae solo al usar el sistema** (FB-176): antes solo se traía al abrir Cotizaciones o Costos por campaña; ahora se intenta al entrar a cualquier pantalla (como mucho cada 6 horas), así se guarda el valor de cada día. El Banco Nación no publica días anteriores: el divisa empezó a guardarse con la v0.53.0, por eso los días previos se cargan a mano en Cotizaciones.
- **Dólar de planta sin tipearlo** (FB-177): el ingreso propone el **dólar divisa venta del Banco Nación del último día anterior a la fecha del ingreso** (en general, el del día anterior) y se puede modificar. Los días que falten se completan solos desde el **histórico del Banco Nación** (últimas 2 semanas). Como respaldo, si no hay ningún divisa, se propone el **dólar mayorista del BCRA (Com. A 3500)**, que también se trae solo con su historial (y se ve aclarado debajo del campo).

## v0.53.0 — Transporte: estado y prioridad de carga; viajes; % sobre facturación; planta; km sin viaje (2026-11-10)
- **Pantallas a todo el ancho** (FB-169): se aprovechan los costados en todas las pantallas para ver más columnas.
- **Estado y prioridad de carga** (FB-172): botón junto a «+ Nuevo viaje» (en Viajes y en el Tablero de transporte). Por unidad, mostrando los dominios: prioridad 1 = la primera en cargar; sin prioridad, al final. Al cargarle un viaje pierde la prioridad y las demás suben; al volver a quedar Disponible va sola al final (y se puede mover). Estados automáticos: **Disponible** (sin viaje o con la descarga completa), **En viaje** (con viaje), **Cargado** (el viaje tiene toneladas de origen). Manuales: **Descargando** (vuelve sola a Disponible al finalizar el viaje), **Taller** (se vuelve a Disponible a mano), Fuera de servicio, Esperando carga y Documentación. El Tablero de transporte se ordena por prioridad. «Mantenimiento» pasa a llamarse **Taller**.
- **Viajes** (FB-171): tilde **«Ocultar anulados»** (se recuerda en cada computadora); el filtro de unidades muestra los dominios; se pueden agregar todas las columnas del viaje (km reales, CTG/RTO, km vacíos, estimados, toneladas netas, aforo, campo, lote, observaciones, etc.).
- **Resultado de camiones** (FB-170): botón **«Ver % sobre facturación»**: debajo de cada gasto, su % sobre la facturación del mes (y del total). También en el PDF.
- **Planta** (FB-173): el dólar propuesto pasa a ser el **Banco Nación divisa venta del día anterior** al ingreso (se puede modificar). Se descarga solo con las cotizaciones; si no se pudo, se carga a mano en Cotizaciones. **Precios de servicios con historial**: cada precio rige «desde» una fecha (cada ingreso toma el vigente a su fecha) y se puede cargar un **precio aparte para Campo Fértil**.
- **Km del GPS sin viaje** (FB-174): en Km por mes → «Km sin viaje»: por mes, km del GPS menos los km de los viajes de cada camión; por día (si el informe del GPS se importó con el detalle diario), los días con km y sin viaje cargado para revisar. Los meses importados antes tienen solo el total: para el detalle por día hay que volver a importar el informe diario de ese mes.

## v0.52.0 — Ingreso a planta: CTG del viaje, puntos redondeados y dólar BNA propuesto (2026-11-07)
- **CTG del viaje** (FB-168): al elegir el viaje en un ingreso a planta (o al registrarlo desde el viaje), el campo **CTG** se completa con el CTG / RTO del viaje.
- **Puntos de humedad redondeados al entero** para el secado: 3,6 → 4; 3,5 → 4; 3,4 → 3. Rige para los ingresos nuevos y los que se editen o se recalculen al facturar; los ya guardados conservan su cálculo.
- **Dólar oficial venta BNA propuesto**: se completa solo con la cotización del día del ingreso (o la última anterior) que ya trae el sistema, y cambia si se cambia la fecha. Se puede escribir otro valor (queda el escrito); debajo se ve el BNA del día con «usar este». Si se guarda vacío, se toma el BNA del día.

## v0.51.0 — Viajes con «Ingreso en planta» (2026-11-07)
- **Nuevo tilde «Ingreso en planta» en el viaje** (FB-167), junto a «Se afora»: marca los viajes que descargan en nuestra planta. En los viajes finalizados (o importados) se marca o se quita desde la ficha del viaje con el botón **«Marcar / Quitar “Ingreso en planta”»** (no cambia importes y queda en la auditoría). La planilla de importación de viajes acepta la columna opcional **«Ingreso en planta»** (Sí / X).
- **Al cargar un ingreso a planta**, el campo Viaje ofrece **solo los viajes marcados «Ingreso en planta» del mismo cereal** que todavía no tienen su ingreso, y el sistema lo controla al guardar. El botón «Registrar ingreso en planta» de la ficha del viaje aparece en los viajes marcados.
- Los viajes que ya tenían su ingreso a planta quedan marcados solos.

## v0.50.0 — Tipografía unificada y tamaño de letra a elección (2026-11-07)
- **Inter en todo el sistema** (FB-166), en lugar de Barlow / Barlow Condensed, servida desde la propia app. Escala única definida en un solo lugar (globals.css) y usada por todas las pantallas: títulos 22 px (600), subtítulos 17 px (600), texto 15 px, menú 14 px (500), tablas 14 px, encabezados de tabla 13 px (600), indicadores 22–26 px (600), textos secundarios 13 px. Interlineado más cómodo.
- Títulos, encabezados de tabla y rótulos chicos **sin mayúsculas forzadas ni letras espaciadas**; filas de tabla con más aire; importes, fechas y cantidades con cifras del mismo ancho (se alinean en columna); textos grises un poco más oscuros (mejor contraste); textos de 10–11 px pasan a 13 px; gráficos con letra más grande.
- **Tamaño de letra a elección**: botones **A− / A / A+** arriba a la derecha (chica, normal, grande, muy grande). Agranda todo en proporción sin romper el diseño y se recuerda en cada computadora.
- Solo cambia la apariencia: ninguna lógica ni dato. Los PDF siguen con su letra (Helvetica).

## v0.49.0 — Planta: inhibidor de olor; precio del cliente al facturar (2026-11-07)
- **Nuevo servicio «Inhibidor de olor»** (FB-163) en los ingresos a planta: kg sin merma × precio U$D / 1000 (igual que la paritaria y la fumigación), con su precio general en Precios de servicios. Vacío en el ingreso = no se aplicó.
- **Precios de servicios: se quitó el precio por cliente.** Queda solo el precio general, que se propone en cada ingreso. El precio de cada cliente se ajusta **al facturar**: en **Servicios a productores** se tildan sus ingresos y, junto con «Pasar a Facturado» y el N° de factura, se indica el precio de cada servicio (y, si hace falta, el dólar del día); se recalculan esos ingresos. Lo que se deja vacío queda como estaba. Queda en la auditoría. Los precios por cliente ya cargados no se borran, pero dejan de usarse.
- **Ingreso a planta según el productor** (FB-164): si es **Campo Fértil**, el cereal es propio y se pide el **campo (obligatorio)**, lote y campaña; si es un **tercero**, se elige acopio, compra o canje, sin campo. El **viaje** solo ofrece los viajes **del mismo cereal** del ingreso (y el servidor lo controla).
- **Facturación de servicios solo en «Servicios a productores»** (FB-165): el ingreso ya no tiene estado ni N° de factura (todo ingreso de un tercero queda pendiente de facturar). **Lo de Campo Fértil no se factura**: no aparece en Servicios a productores y va como **gasto del campo** en el estado de resultados agrícola (línea nueva «Servicios de planta», neto en pesos, en la campaña del ingreso). Los ingresos propios ya cargados pendientes pasan a «Propio: gasto del campo».

## v0.48.1 — Revisión de seguridad de la v0.48.0 (2026-11-07)
- Revisión de seguridad de lo nuevo (Rentabilidad de flota, importar lotes, pasar lotes de campo): todas las pantallas, acciones y exportaciones exigen sesión y el permiso que corresponde (probado sin sesión, con Logística y con Chofer); sin consultas armadas a mano ni claves en el código; Excel y CSV no ejecutan fórmulas.
- **Librerías actualizadas** para cerrar fallas de seguridad conocidas (solo versiones menores, sin cambios de funcionamiento): Next.js 16.4.5, Prisma 7.10.1, Zod 4.6.7, Vitest 5.1.0 y sus dependencias (sharp, deepmerge-ts, fast-uri, source-map-js, mysql2, vite). `npm audit`: 0 vulnerabilidades.
- **Importar lotes**: el servidor vuelve a controlar los datos que manda la pantalla (números, campo elegido y largo de los textos) aunque se los altere a mano.

## v0.48.0 — Rentabilidad de flota (2026-11-07)
- **Nuevo «Rentabilidad de flota»** (FB-161), en Costos. Estado de resultados operativo de cada **tractor**, **acoplado**, **conjunto tractor + acoplado** o **toda la flota**: A. Ingresos (fletes, retornos, servicios adicionales, otros) − B. Variables (combustible, peajes, viáticos, comisiones, carga y descarga, gastos de retorno, reparaciones en viaje, otros) − C. Fijos (seguros, patentes e impuestos, revisión técnica, mantenimiento, cubiertas, sueldos y cargas fijas, otros) − D. Depreciación = **resultado operativo (EBIT)**, mes a mes. Los gastos generales de flota se muestran aparte.
- Cuatro vistas: **Estado de resultados**, **Rentabilidad por viaje** (ida + retorno, km cargados y vacíos, ingreso/costo/resultado por km, aviso cuando el regreso vacío vuelve no rentable un viaje), **Comparativo de flota** y **Evolución mensual** (con gráficos). Filtros: período o campaña, tractor, acoplado, chofer, cliente, tipo de viaje y zona. **Exporta a Excel y PDF**.
- **Clic en cualquier importe → cada movimiento que lo compone**, con su origen (y enlace) y, si es una parte de un reparto, de dónde sale.
- **Indicadores**: ingreso, costo y resultado por km, rentabilidad %, % de km cargados y vacíos, litros cada 100 km, mantenimiento por km, viajes, viajes sin retorno, retornos cargados/parciales/vacíos, días disponibles, trabajando y parados por motivo (falta de asignación, mantenimiento, espera de carga, documentación, otros).
- **Depreciación lineal** desde la ficha de cada tractor o acoplado (sección «Depreciación y baja»: incorporación, valor de adquisición, residual, vida útil, valor asegurado, baja); si no se carga, sigue la amortización manual de siempre (nunca las dos).
- **Gastos compartidos** entre varios equipos (se cargan una vez y se reparten por km, viajes, días, valor asegurado, partes iguales o % manual) y **gastos generales de flota** (no se reparten). También suman en «Resultado de camiones» y en «Rentabilidad».
- **Ingresos de flota** (servicios adicionales y otros) e **historial tractor + acoplado** (se registra solo al cambiar un equipo; se puede completar hacia atrás).
- **Cierre de mes**: guarda la foto del mes; lo que se cargue o corrija después se ve como diferencia y se registra como ajuste. Se puede reabrir (queda en la auditoría).
- **Campos y lotes por separado** (FB-162): **Importar campos** ya no exige el arrendamiento: solo el nombre; si faltan hectáreas, tenencia, forma o valor por ha, el campo se importa igual y queda «a revisar» (las celdas vacías no borran lo cargado). Nuevo **Importar lotes** (solo los lotes, sin campaña, con la planilla de lotes): en la vista previa se elige **a qué campo del sistema corresponde** cada nombre de campo de la planilla (o lote por lote), porque el nombre puede no coincidir; se propone el que tiene el mismo nombre. Nueva pantalla **«Pasar lotes a otro campo»** (Campos y Lotes): se tildan lotes y se pasan juntos a su campo correcto; sus cultivos, labores, ganadería, viajes e ingresos a planta van con el lote.
- Gastos de viaje: nuevos tipos **«Carga y descarga»** y **«Reparación en viaje»**. Estados de equipo nuevos: **«Esperando carga»** y **«Documentación»** (se marcan a mano desde la ficha, como el taller).

## v0.47.0 — Módulo Planta: ingresos de cereal, stock, servicios y precios (2026-11-07)
- **Nuevo módulo «Planta»** (FB-160), en el menú con: Ingresos, Stock de cereal, Servicios a productores, Silos y Precios de servicios.
- **Ingresos a planta**, con los datos de la planilla: fecha, fecha de carta de porte, localidad, romaneo, carta de porte, CTG, cereal, productor, campo, transporte, chofer; **lo declarado** por el productor (kg, kg con merma, mermas) y **lo medido por la planta** (kg sin merma, merma, kg con merma = a liquidar, humedad, a cuánto se dejó, puntos, PH, factor de calidad, silo, observaciones). Muestra la diferencia con lo declarado.
- **De quién es el cereal**: propio (con campo, lote y campaña), **acopio** de un tercero (sigue siendo de él), **compra** o **canje**. **«Directo»**: no entra a planta, no mueve stock.
- **Flete**: desde un viaje de Transporte (botón **«Registrar ingreso en planta»** en el viaje, que completa los datos) o a cargo del productor (transporte, chofer y patente a mano). Un viaje tiene un solo ingreso.
- **Servicios al productor**: paritaria y fumigación = kg sin merma × precio / 1000; secado = kg sin merma × precio × puntos / 1000, en U$D, pasados a pesos con el dólar oficial venta BNA, más IVA 21 %. **Lista de precios** general y por cliente (ej. Campo Fértil U$D 3), que se propone en cada ingreso y se puede cambiar ahí.
- **Servicios a productores**: saldo de cada productor por estado (pendiente, facturado, cobrado, descontado) y la lista de ingresos con sus servicios; se tildan y se pasan de estado (con N° de factura).
- **Stock de cereal** por cereal, silo y dueño (propio o cada tercero en acopio). Los egresos se agregan en la próxima etapa.
- **Silos** de la planta y **humedad base** de cada cereal (Productos transportados).

## v0.46.0 — Unificar clientes repetidos; popup por cliente y camión con el camión como título (2026-11-05)
- **Unificar clientes** (FB-159): en **Clientes → «Unificar clientes»** se elige el cliente que queda (con el nombre correcto) y los repetidos (ej. «Wagner Ruben» → «Wagner»; arriba se sugieren los parecidos). Todos sus viajes, facturas y notas, cobranzas, tarifas y reglas de comisión pasan al que queda, en una sola operación. Los repetidos no se borran: quedan dados de baja y su nombre se recuerda, así una planilla de viajes que traiga «Wagner Ruben» se carga en «Wagner» (lo avisa la vista previa), y el alta rápida desde un viaje también lo respeta. Si el que queda no tenía CUIT, toma el del repetido. Queda en la auditoría.
- **Popup del resultado de camiones, «Por cliente y camión»** (FB-158): cada camión aparece como título, con su cantidad y subtotal, y debajo la lista de sus clientes.

## v0.45.0 — Service y cubiertas por km (estimado); estado de resultados de camiones en PDF (2026-11-05)
- **Service y cubiertas estimados por km** (FB-155): en Resultado de camiones, sección **«Service y cubiertas por km (estimado)»**, se carga un **$ por km general** para el service y otro para las cubiertas, cada uno desde un mes. Cada mes suma **km del mes × $/km** a cada camión (con los km de «Km por mes» o, si no hay, del odómetro). Sirve hasta tener el dato real: desde el mes en que se carguen los reales, se carga 0 (los meses anteriores no cambian). También cuenta en Rentabilidad.
- **Nuevo renglón «Cubiertas»** en el estado de resultados de camiones (antes iban dentro de Mantenimientos), que pasa a llamarse **«Mantenimientos (service)»**. En el popup, el estimado aparece como «Service estimado: 9.000 km × $ 120/km».
- **ERP.bat → 10 y → 14 ya no quedan colgados en «Conectando con el servidor»** (FB-157): la prueba de conexión se corta a los 45 segundos y explica qué revisar (que el ERP abra, que la red no bloquee el puerto 22, que el servidor esté encendido); las conexiones trabadas se cortan solas a los ~30 segundos. Si es falta de conexión, ya no pide autorizar la llave de nuevo.
- **Estado de resultados de camiones en PDF** (FB-156): botón **«Descargar PDF»** con la misma tabla (camión o flota completa y el período elegidos; con «Ver desglose», también la liquidación por chofer), resultado, margen e indicadores.

## v0.44.0 — Categorías de gastos de flota configurables; peajes desde Gastos; detalle de cada renglón del resultado (2026-11-04)
- **Estado de resultados de camiones: clic en un renglón → cómo está compuesto** (FB-151). Se abre una ventana con cada importe que forma esa línea, mes por mes: viajes facturados, comisiones y sueldos de choferes (con la parte que le toca al camión), ajustes, gastos de viajes y peajes, cargas de combustible, mantenimientos y cubiertas, amortización y cada gasto de flota (categoría y descripción). Con «Flota completa» muestra también la unidad. Suma exactamente lo mismo que la tabla. Se cierra con «Cerrar», tocando afuera o con Esc.
- **El popup es del mes y la línea donde se hace clic** (FB-154): clic en el importe de junio de Facturación → los viajes facturados en junio (por camión, por cliente…). Clic en el nombre del renglón o en el Total → todo el período. Con un camión elegido, no se ofrece el desglose por camión.
- **El popup se adapta a como lo quiera ver cada uno** (FB-153): arriba se elige **Detalle**, **Por camión**, **Por cliente** (en Facturación; por chofer en Liquidación, por categoría o tipo en el resto) o **Por cliente y camión**, con cantidad e importe, ordenado de mayor a menor; y **Mes a mes** o **Todo el período**. Lo elegido se recuerda en ese navegador para cada renglón.
- **Gastos de flota: filtro por fechas** (FB-152): «Desde» y «Hasta» junto al buscador, con la cantidad y el total de lo filtrado; «Exportar CSV» respeta el filtro.
- **Categorías de gastos de flota** (FB-150): se crean y se editan en **Gastos de flota → Categorías**, o directamente desde **Nuevo gasto** con «+ Nueva categoría». Cada categoría dice **a qué línea del resultado de camiones va** (Peajes, Leyes sociales, Gastos fijos, Revisión técnica u Otros gastos). Las de siempre siguen igual (mismas líneas).
- **Peajes desde Gastos**: viene creada la categoría **«Peaje»**, que suma en la línea **Peajes** del estado de resultados de camiones y en Rentabilidad (junto con los peajes cargados en los viajes). Sirve para cargar, por ejemplo, el resumen mensual de telepeaje por camión, también repartido o importado desde la planilla (en la columna «Tipo de gasto» se puede poner el nombre de cualquier categoría).

## v0.43.1 — Nuevo gasto de flota: elegir la unidad; gastos que se repiten cada mes (2026-11-04)
- **Gastos que se repiten todos los meses, como las amortizaciones** (FB-149): en «Nuevo gasto», en «Meses» se elige **«Repetir el mismo importe cada mes»**: desde la fecha, el mismo importe se carga la cantidad de meses indicada (ej. rastreo satelital de $ 35.000 por mes, 12 meses desde el 01/11/2026 → 12 gastos «Rastreo (mes 3/12)»). La otra opción sigue siendo dividir el total en cuotas.
- **Nuevo gasto de flota: se elige la unidad (tractor + acoplado)** (FB-148), ej. «AA174HC + AA174HB», en lugar de cada dominio por separado. Aparte se listan solo los tractores y acoplados que no están en ninguna unidad, y los otros equipos. El gasto de una unidad se carga a su tractor, que es donde ya suman los costos del acoplado en el resultado de camiones.

## v0.43.0 — Repartir gastos de flota entre vehículos y meses; PDF de rentabilidad por camión más espaciado (2026-11-03)
- **Repartir un gasto «Según el uso del mes» (estimado)** (FB-147): tercera forma de repartir entre vehículos, en proporción a los **km del mes de la fecha** («Km por mes», GPS); si ese mes no tiene km cargados, a la **cantidad de viajes** de cada uno. Antes de guardar muestra los km o viajes de cada vehículo y su parte; si se reparte en meses, usa la misma proporción en todos. Queda anotado en el gasto que es una estimación.
- **Camiones mostrados como unidad: tractor + acoplado** (FB-146), ej. «AA174HC + AA174HB»: en Estado de resultados de camiones (selector, título y amortizaciones), Rentabilidad (camiones, detalle y viajes), los reportes Rentabilidad por camión / por viaje / Viajes y en el filtro «Camión» de los reportes. Si un tractor o acoplado no está asignado a una unidad, se muestra solo esa parte. En los viajes se usa el acoplado con el que viajó.
- **Ficha de camiones y acoplados ordenada** (FB-145): primero la **ficha técnica** (patente, marca, modelo, año…), después la **documentación**, el estado (solo para ver, con días parado e historial) y los costos. El estado lo cambian los viajes (En viaje / Disponible); a mano solo se marca **taller (mantenimiento)** o **fuera de servicio**, y desde ahí se vuelve a Disponible (no mientras esté en un viaje en curso). En «otros equipos» (máquinas) el cambio manual sigue completo.
- **Viajes: toneladas de aforo** (FB-144). Al tildar «Se afora» aparece «Toneladas de aforo»: el monto al cliente y al chofer/fletero (tarifa llena o %) se calcula sobre esas toneladas en lugar de las reales. También al modificar tarifas, al finalizar el viaje y al «Actualizar montos» de una liquidación. Se ve en el detalle del viaje y en la exportación. Si se tilda «Se afora» sin cargar toneladas, se calcula sobre las reales.
- **Nuevo gasto de flota: repartir el gasto** (FB-143). Se tildan uno o varios vehículos (camiones, acoplados u otros equipos, con «Tildar todos»). Con varios, se elige **en partes iguales** o **con el monto de cada uno** (la suma tiene que dar el total). Además se puede **repartir en meses** (ej. 12: un seguro anual queda en 12 cuotas, una por mes desde la fecha). Antes de guardar muestra cuántos gastos se van a cargar. Se crea un gasto por vehículo y por mes («Seguro (cuota 3/12)»), con centavos exactos, y cada uno suma al resultado de su camión en su mes. Un solo vehículo y 1 mes es el gasto de siempre.
- **Reportes → Rentabilidad por camión, PDF** (FB-142): más espacio entre equipo y equipo y una línea fina que separa cada uno.

## v0.42.2 — Ningún camión «En viaje» sin viaje cargado; ingresos de la rentabilidad por camión sin internos (2026-11-02)
- **Rentabilidad por camión (reporte y pantalla): los viajes a Campo Fértil y los movimientos internos ya no suman como ingreso** (FB-141), igual que en el Estado de resultados de camiones. Su costo (chofer, combustible, etc.) sigue contando para el camión. Así las dos pantallas dan lo mismo.
- **Tablero de transporte** (FB-140): un tractor o acoplado que figuraba «En viaje» (o cargando, regresando…) sin ningún viaje en curso vuelve solo a **Disponible** al abrir el tablero, con el motivo «Sin viaje en curso» en su historial. Eran equipos que habían quedado trabados por un error anterior al anular viajes (corregido en v0.41.0).

## v0.42.1 — Reporte «Rentabilidad por camión»: chofer y km del período (2026-11-02)
- **Reportes → Rentabilidad por camión** (FB-133): más espacio entre camión y camión y, debajo de la patente, el chofer de ese camión con su número. En el Excel (CSV) va como «patente · chofer».
- **Km según las fechas del filtro** (FB-138): en ese reporte y en Rentabilidad → Camiones los km salen de «Km por mes» (Flota, los del GPS) de los meses del período, con su total; si el filtro toma solo una parte de un mes, cuenta la parte proporcional a los días (ej. del 1 al 15 de octubre, la mitad de los km de octubre). Si un camión no tiene km por mes cargados, se usa el cuentakilómetros de las cargas de combustible, como antes. Con esos km se calcula también el costo por km.
- **Estado de resultados de camiones: el desglose de choferes ya no muestra la cantidad de viajes** (FB-139); siguen el sueldo fijo y los ajustes.

## v0.42.0 — Viajes: tarifa llena o %, se afora, movimiento interno con RTO propio; N° de chofer; amortización por meses (2026-11-02)
- **Tarifa al chofer/fletero: «¿Se paga tarifa llena?»** (FB-130). «Sí, llena»: cobra la misma tarifa que el cliente. «No, un %»: se escribe el % y cobra esa parte de la tarifa del cliente (ej. 85 %). También se puede dejar «Tarifa aparte» y cargarla a mano como siempre. Se ve en el detalle y en la exportación. Los viajes importados quedan como tarifa llena.
- **«Se afora»** (FB-131): tilde informativo en el viaje.
- **«Movimiento interno»** (FB-132): no se factura ni suma como ingreso en los resultados. Su RTO sale de un talonario interno por año (**2026-01, 2026-02…**, vuelve a 1 cada año); se asigna solo al guardar.
- **Cada chofer tiene su número** (FB-129): «1 - Albornoz». Se asigna solo al crearlo (los ya cargados se numeraron por orden de alta). Aparece en la lista de choferes, en los viajes, en la cuenta corriente y en los reportes de rentabilidad (camiones, choferes y desglose de la liquidación en el estado de resultados de camiones).
- **Rentabilidad → Camiones y Estado de resultados de camiones** (FB-133): más espacio entre camión y camión, y debajo de la patente el chofer de ese camión (el de su equipo o, si no tiene, el chofer habitual).
- **Amortizaciones con cantidad de meses** (FB-134): además de «desde el mes», se puede indicar cuántos meses se repite; vacío = hasta que se cargue otro valor.
- **Publicación automática con backup** (FB-137): una vez activada, cuando se publica una versión el servidor la detecta en pocos minutos, hace el backup (en el servidor y en Google Drive) y se actualiza solo. Si el backup falla, no se actualiza.
- **Cuenta corriente del chofer: «Solo pendiente» o «Todo»** (FB-136). Por defecto muestra solo lo pendiente de pago (liquidaciones a pagar, ajustes y adelantos sin orden de pago) con su saldo; tildando «Todo» se ve la cuenta corriente completa. El saldo de arriba es siempre el total. **El PDF respeta la misma opción** (con «Total pendiente» al pie) y muestra el N° de chofer.
- **Cuenta corriente del chofer: se quitó el botón «Liquidación»** (FB-135), que traía todo lo pendiente sin preguntar. Las liquidaciones se arman desde el botón «Liquidaciones» de arriba, eligiendo el período.

## v0.41.1 — Mudanza al servidor propio; solo la versión abajo del menú (2026-10-30)
- **El ERP se mudó a https://erp.campofertilsrl.com** (servidor propio en Hostinger, FB-108/124). La dirección vieja de Netlify lleva sola a la nueva; los usuarios y contraseñas son los mismos.
- **Abajo del menú (y en el login y Configuración) se ve solo la versión** (FB-123), sin «Etapa 10». En el servidor de producción no se muestra el entorno; en las pruebas sí (para no confundirlas).

## v0.41.0 — Anular viajes (también finalizados); botones Liquidaciones / Adelantos / Ajustes / Órdenes de pago con filtros; suma al centro; cuenta corriente con barra propia (2026-10-29)
- **Fletero nuevo desde el viaje** (FB-122): con «Equipo de tercero», en «Fletero» se escribe el nombre y, si no existe, «+ Crear». Queda como proveedor con rubro «Fletero» (su CUIT y condición fiscal se completan después en Proveedores).
- **Anular viajes, también los finalizados** (FB-121): desde la ficha del viaje («Anular el viaje», con motivo; si tiene retorno, se puede anular junto) o desde la lista de Viajes tildando varios y «Anular los tildados». Quedan visibles como **Anulado** (antes «Cancelado»), con el motivo en su historial, y dejan de contar en facturación, liquidaciones y resultados. Sirve para los viajes importados (entran finalizados). Todo o nada: no se anula un viaje liquidado o facturado (primero se anula esa liquidación o factura), ni una ida sin su retorno. Si estaba en curso, el camión y el acoplado vuelven a Disponible. Nada se borra.
- **Cuenta corriente de choferes: botones «Liquidaciones», «Adelantos», «Ajustes» y «Órdenes de pago»** (FB-119/120). El nuevo **Ajustes** lista los ajustes de todos los choferes: ahí se aclara a qué va cada uno («Va a», se guarda al elegir) o varios juntos (los tildados o todos los de la lista). El «Va a» ya no aparece en la cuenta corriente (solo un aviso si el chofer tiene ajustes sin clasificar, con el enlace).
- **Filtros por fechas, chofer y estado en las cuatro pantallas**: Liquidaciones (por la fecha de fin del período), Adelantos (situación), Ajustes (pendiente de pago / pagado, y «Va a») y Órdenes de pago (vigente / anulada). Con filtro se ve la cantidad y el total.
- **Cuenta corriente del chofer con su propia barra para subir y bajar y el encabezado fijo** (FB-118): Fecha / Tipo / Comprobante / Detalle / Importe / Saldo siempre a la vista; un poco más compacta para que entre a lo ancho.
- **La suma con Ctrl + clic flota abajo y al centro** de la pantalla (FB-117): a la derecha la tapaba el cartel de Netlify. El «Va a» de los ajustes se achica para que la cuenta corriente entre a lo ancho.

## v0.40.0 — Km CTG/RTO y km reales; pago a choferes con varios medios; se quita la mercadería propia (2026-10-29)
- **Pago a choferes: total, monto, medios y «Registrar» quedan fijos abajo de la pantalla** (FB-116) mientras se recorre la lista de lo pendiente; más compacto.
- **Clasificar ajustes desde la cuenta corriente del chofer** (FB-115): cada ajuste muestra su «Va a» en el renglón y se cambia ahí mismo (se guarda al elegir). Si hay ajustes sin clasificar, arriba de la tabla aparece un aviso para clasificarlos **todos juntos** de una vez (pensado para los cargados antes de la clasificación).
- **Clasificación de ajustes («Va a») se guarda sola al elegirla** (FB-114): antes había que tocar «Guardar» en cada renglón y, si se cambiaban varios y se guardaba uno, los otros no quedaban.
- **Adelantos: filtros por chofer y por situación** (Pendiente / Descontado / Anulado) (FB-113), junto con el de fechas; muestra la cantidad y el total de lo filtrado.
- **Cuenta corriente del chofer más simple** (FB-112): al entrar a un chofer se ve solo su cuenta corriente. Los botones Adelanto y Ajuste solo cargan uno nuevo (ya no listan los hechos); un adelanto o ajuste ya cargado se abre haciendo clic en su comprobante de la cuenta corriente, para anularlo o clasificarlo («Va a»). La suma con Ctrl + clic queda **flotando abajo de la pantalla** y los renglones elegidos se pintan con el verde de la empresa.
- **Pago a choferes con varios medios** (FB-111): «+ Agregar otro medio» (ej. cheque + efectivo), cada uno con su importe, su caja o banco y el N° de cheque / referencia. El monto pagado es la suma. Cada medio que sale de una caja o banco deja su movimiento; la orden de pago y su PDF muestran el detalle. Las órdenes ya cargadas quedan con su medio de siempre.
- **Viajes: dos campos de km** (FB-109): **Km CTG/RTO** (los de la carta de porte; se siguen proponiendo los guardados del recorrido) y **Km reales** (los recorridos de verdad). Los cálculos (comisión por km, km cargados del resultado de camiones, distancias por recorrido) usan los **CTG/RTO**; si faltan, los reales. Se ven en el detalle del viaje y en la exportación.
- **Importar viajes**: la columna «Kilómetros» (o «Km CTG/RTO») son los km CTG/RTO; se puede agregar una columna «Km reales». Al volver a importar se completan los dos si faltan.
- **Se quitó «Mercadería propia»** (FB-110) del formulario, de la importación, de los listados y de los reportes agrícolas (el ingreso del lote sale de las cosechas cargadas). No se usaba; las columnas quedan en la base sin uso (no se borró nada).

## v0.39.0 — Ajustes del chofer en el estado de resultados (FB-102) (2026-10-27)
- **Ajustes del chofer → «Va a (resultado)»**: Liquidación del chofer, Gastos de viaje o No va al resultado. Se elige al cargar el ajuste y se puede cambiar en la lista de ajustes.
- **Resultado de camiones**: los ajustes de liquidación suman (o restan, si son en contra) en «Liquidación choferes» —y en el desglose de cada chofer—; los de gastos de viaje, en «Gastos de viajes». Cuentan en el mes de su fecha, repartidos entre los camiones según los viajes del chofer ese mes. Los ajustes ya cargados quedan «sin clasificar» (no entran) y la pantalla avisa cuántos hay en el período.
- **Anular adelantos** (FB-104): en la cuenta corriente del chofer, el botón «Adelanto» muestra también sus adelantos, con «Anular» y el **motivo** (también en la lista general de Adelantos). Un adelanto ya descontado en una orden de pago se anula anulando esa orden. Anulado, deja de restar en la cuenta corriente.
- **Importar adelantos dentro de la pantalla de Adelantos** (FB-105): el botón «Importar adelantos» abre el importador en esa misma pantalla, arriba de la lista. Se sacó el botón de la cuenta corriente; el enlace viejo lleva a la pantalla nueva.
- **Adelantos: filtro por fechas** (FB-106): Desde / Hasta, con la cantidad y el total del período (sin anulados) y lo pendiente de descontar del período. Las fechas se guardan con la vista, si se guarda una.
- **Pago a choferes: pagar menos que lo elegido** (FB-107): si el monto pagado es menor, lo que falta sale de lo último elegido (por fecha) y queda como un **ajuste a favor del chofer** (comprobante aparte, con su PDF), pendiente para el próximo pago. La orden de pago lo muestra en un renglón. Ese ajuste no vuelve a sumar en el estado de resultados (ya está por su comprobante original). Anulando la orden se anula también ese ajuste (salvo que ya se haya pagado en otra orden).
- Incluye v0.38.1 (suma con Ctrl + clic).

## v0.38.1 — Sumar renglones con Ctrl + clic en la cuenta corriente del chofer (FB-101) (2026-10-27)
- **Cuenta corriente de choferes**: Ctrl + clic (Cmd + clic en Mac) sobre los renglones los va marcando; abajo se ve cuántos hay elegidos, lo **a favor**, lo **en contra** y el **neto**. Ctrl + clic de nuevo desmarca; Esc o «Limpiar» desmarcan todo. Ctrl + clic sobre el N° de comprobante sigue abriéndolo en otra pestaña.

## v0.38.0 — Km del viaje y distancias por recorrido (FB-100) (2026-10-24)
- **Viajes → «Km del viaje»** en el formulario (y en la ficha del viaje). Al elegir origen y destino se proponen los km guardados de ese recorrido (se pueden cambiar).
- **Transporte → Distancias** (nuevo): km de cada recorrido origen ↔ destino (sirve para la ida y la vuelta). Se guardan solos con el primer viaje de cada recorrido que tenga km (cargado a mano o importado) y se pueden corregir a mano. Al publicar se completan con los km de los viajes ya cargados (el más reciente de cada recorrido).
- Incluye v0.37.1 (km cargados y % en el resultado de camiones).

## v0.37.1 — Km cargados y % en el resultado de camiones (FB-099) (2026-10-24)
- **Resultado de camiones → Indicadores**: «Km recorridos (total del mes)» de los camiones, nuevo **Km cargados (viajes)** —suma de los km cargados de los viajes del mes (o los reales si el viaje no los tiene)— y **% km cargados** = km cargados ÷ km recorridos. También en la columna Total.

## v0.37.0 — Estado de resultados agrícola por campo y neto por viaje (FB-084/085) (2026-10-23)
- **Costos → Estado de resultados agrícola** (nuevo): por campaña, una columna por campo (y el total), en pesos o en dólares. Ingreso − semilla − movimiento de suelo previo − herbicidas y fitosanitarios − fertilizantes − combustible − combustibles varios − mano de obra − luz − internet − arrendamiento − servicios de terceros − comisión de ingenieros − comisiones de fumigadores, fertilizadores y drones − otros = **resultado** (y por ha). **Clic en un campo**: el detalle de cada línea con los movimientos que la forman (labores, insumos, gastos, viajes).
- **Gastos de la campaña**: mano de obra, luz, internet, etc. Sin campo, se reparten entre todos los campos según las ha sembradas; con campo, son de ese campo.
- **Precio por ha de labores** (fumigación, fertilización, drones…), con fecha desde la que rige: se usa en las labores de ese tipo que no tienen importe cargado. Nuevo tipo de labor «Aplicación con drones».
- **Neto de la mercadería propia por viaje** (FB-085, retomado): % de merma o toneladas netas en el viaje (a mano o al importar viajes, con Campo, Lote, Merma % y Kilos netos). El **ingreso** del campo sale de esos viajes: toneladas netas × pizarra de Rosario del día del viaje.
- No incluye el flete con camiones propios (ya está en el resultado de camiones) ni la maquinaria propia.
- **Volver a importar viajes completa lo que falta** (FB-097): un viaje ya cargado no se duplica, pero se le completan los datos que le falten (km, tarifa, carta de porte, cereal, origen y destino, campo y lote, neto, observaciones). Nunca se pisa un dato cargado: si la planilla trae otro valor, se avisa. La tarifa no se completa en un viaje facturado; si el chofer todavía no tiene tarifa y el viaje no está liquidado, se le completa también (con su comisión).
- **Resultado de camiones → «Ver desglose» de Liquidación choferes** (FB-098): cuánto corresponde a **cada chofer** mes a mes (con sus viajes y, si tiene, el sueldo fijo que incluye).

## v0.36.0 — Consumo por equipo con los km por mes (FB-095) (2026-10-23)
- **Combustible → Consumo por equipo**: si un equipo no tiene km del odómetro en sus cargas (por ejemplo, las importadas), calcula **km/l, l/100 km y $ por km** con los **km por mes informados** (GPS). Usa solo los meses que tienen km y cargas, con sus litros y su gasto. En «Km medidos» aparece la aclaración «km por mes (GPS)».
- **Filtros en el cuadro de consumo** (FB-096): por **dominio** y por **fechas** (desde/hasta), independientes del filtro del listado de cargas. El cuadro muestra el **dominio** (patente) en vez del código interno.
- Alerta: un mes que consume más de la tolerancia (CONSUMO_DESVIO_PORC, 15 %) sobre el promedio del equipo aparece en la columna Alertas.

## v0.35.0 — Importar combustible y km del GPS, en una sola pantalla (FB-089/090) (2026-10-23)
- **Flota → Importar km y combustible** (nuevo, solo Administración): una sola entrada del menú con dos solapas, «Km por camión y mes» y «Cargas de combustible».
- **Importar cargas de combustible** (FB-090) con la planilla nueva (`planilla-combustible.xlsx`): Día, Proveedor, Dominio, Importe y Litros. El precio por litro se calcula (importe ÷ litros). Un proveedor que no existe se da de alta, y se avisa antes de confirmar. No duplica: la misma carga (dominio, día, litros e importe) da error. Las cargas entran en los costos del camión y en los litros del mes.
- Permiso nuevo **Combustible → Importar**: lo tienen solo Administrador y Administración. Los operarios siguen cargando a mano como siempre, pero no pueden importar.
- **Importar km** acepta el **informe del GPS tal como sale** (Orden, Entidad, Alias, Tipo, Fecha GPS, Distancia recorrida (km)…): suma los km de todos los días de cada vehículo por mes y los redondea al km.
- La **Entidad** tiene que ser la patente (o el interno) cargada en Flota; los vehículos que no están en Flota quedan marcados y no se importan.
- Km del mes = **suma de la Distancia recorrida por dominio y mes**. Si el informe repite una fila **idéntica** (pasa con el día 1 al cambiar de mes), se cuenta una sola vez; si la fila repetida tiene **datos distintos**, se suman las dos. La vista previa avisa en cada caso.

## v0.34.0 — Km por camión y mes, solo Administración (FB-088) (2026-10-23)
- **Flota → Km por mes** (nuevo): grilla del año con los km totales de cada camión por mes, más una carga o corrección a mano. Si el mes ya tenía km, se reemplazan; si se guarda vacío, se quita el dato.
- **Importar km** con la planilla nueva (`planilla-km-camiones.xlsx`): Mes, Camión (interno, patente o nombre del equipo; los km van al tractor), Km y Observaciones. La vista previa muestra los errores por fila y avisa qué meses se reemplazan.
- **Solo Administración**: el permiso nuevo «Km por camión y mes» lo tienen solo los roles Administrador y Administración. Logística, Mantenimiento y Campo (los operarios que cargan combustible) no ven el menú ni pueden abrir la pantalla. El rol Consulta solo puede verla.
- El **estado de resultados de camiones** usa estos km para «Km recorridos» y «Litros / km». Si un camión no tiene km informados en un mes, sigue tomando el odómetro de las cargas de combustible.

## v0.33.0 — Tarifas editables, secciones por usuario y Ganadería aparte (FB-076 a FB-079) (2026-10-17)
- **Modificar tarifas de un viaje ya cerrado** (FB-077): botón «Modificar tarifas» en la ficha del viaje. La del **cliente** se puede cambiar hasta que el viaje tenga factura; la del **chofer**, hasta que esté en una liquidación (si ya está, hay que anularla primero); la del **fletero**, siempre. Se recalculan los importes con las toneladas del viaje y queda en la auditoría. La del chofer sigue sin poder superar la del cliente.
- **Secciones habilitadas por usuario** (FB-076): en Usuarios → ficha, casillas por sección del menú (Transporte, Choferes, Agricultura, Ganadería, Flota…). Al habilitar una sección el usuario recibe lo que tiene su rol en ella (o solo «ver» si el rol no la tiene); al deshabilitarla, se le quita todo. El detalle fino sigue en la matriz de permisos.
- **Ganadería aparte** (FB-078): grupo propio en el menú, **Ganadería → Lotes con ganadería** (lotes con ganado por campaña y la parte del costo del campo que les toca), con permiso propio «Ganadería». Cargar o terminar ganado en un lote ahora exige ese permiso (lo lleva otra gente que la agricultura).
- **Tablero de siembra** (FB-079): acceso directo desde la lista de campos, y el aviso de «sin siembras» explica cómo cargarlas (importar lotes por campaña).
- **Pago a choferes con filtro por fechas** (FB-086): en Cuenta corriente → Pago, «Desde/Hasta» deja a la vista y tildado solo lo pendiente de ese período. Cada renglón muestra su fecha.
- **Monto pagado** (FB-087): se puede poner lo que realmente se pagó. Si es más de lo elegido, la diferencia queda en la cuenta del chofer como adelanto (saldo en contra) y aparece para descontar en el próximo pago. La orden de pago muestra el renglón «Pagado de más» y el total pagado real (también en caja/banco).

## Corrección: ERP.bat → 13 con pagos del arrendamiento (FB-083) (2026-10-11)
- «Borrar campos para volver a importarlos» fallaba sin borrar nada cuando había **pagos del arrendamiento** cargados (tabla nueva de v0.30.0). Ahora también los borra y los muestra en el conteo. Solo cambia el script de la PC (no hace falta publicar online).

## v0.31.1 — Sin Finanzas y sin facturación en el tablero de transporte (FB-082) (2026-10-11)
- **Finanzas deshabilitado para todos los usuarios** (también el administrador): facturación, cobranzas, facturas y pagos de proveedores, cuentas corrientes y caja y bancos desaparecen del menú y del Dashboard, y sus pantallas no se pueden abrir. Los permisos guardados no se borran: si se vuelve a habilitar, quedan como estaban. En Usuarios/Roles esos ítems figuran como «módulo deshabilitado para todos».
- **Tablero de transporte**: se sacaron «Facturados en el período», «Pendientes de facturar» y la lista de pendientes de facturar (la facturación no se lleva por el ERP). La ficha del viaje ya no muestra el dato de facturación.

## v0.31.0 — Estado de resultados de camiones mes a mes (FB-081) (2026-10-11)
- **Costos → Resultado de camiones** (nuevo): mes a mes, de toda la flota o de un camión. Facturación (viajes a terceros: el cliente no es Campo Fértil) − liquidación choferes − leyes sociales − gastos de viajes − combustible − mantenimientos (repuestos + mano de obra o servicio completo, y cubiertas) − peajes − amortizaciones − gastos fijos (seguro, patente, rastreo) − revisión técnica − otros = **resultado**, con el margen sobre la facturación.
- Indicadores: viajes, km recorridos, litros de gasoil y **litros / km**.
- **Amortizaciones**: valor mensual por camión, cargado a mano; se repite todos los meses hasta que se carga uno nuevo (los meses anteriores no cambian).
- **Importar gastos de flota** (planilla nueva): leyes sociales, seguro, patente, rastreo satelital, revisión técnica y otros, con **N° de factura** si el gasto la lleva. No duplica. Lo que falte se carga a mano en Gastos de flota (también con N° de factura).
- Incluye todo lo de v0.30.0 (campos con arrendamiento, lotes por campaña, cotizaciones y costos por campaña).

## v0.30.0 — Campos con arrendamiento, lotes por campaña y costo por lote (FB-080) (2026-10-11)
- **Campos** se importa aparte (planilla de campos): solo el campo, con su **arrendamiento**. Formas: **monto por ha** (en pesos o dólares), **grano por ha** (quintales de soja, maíz, trigo, girasol o sorgo) o **kilos de carne por ha**. En un campo **propio**, ese valor es el **valor estimado**.
- **Lotes por campaña** se importan en otra planilla: una fila por lote y campaña, con su uso (**Agricultura** con el cultivo, o **Ganadería**). Un lote puede cambiar de uso de una campaña a otra, y tener dos cosechas en la misma (ej. trigo y después soja).
- **Agricultura → Costos por campaña** (nuevo): costo de cada campo en la campaña, **repartido solo entre los lotes según las hectáreas que usa cada uno** (con 500 ha, 100 de sorgo y 300 de trigo: 25 % y 75 %). Muestra las **hectáreas sin usar** y cuánto costaron, el resultado de cada lote (ingreso − costo de producción − costo del campo) y aparte los **lotes con pérdida**. Botón **Ver en: $ Pesos / US$ Dólares**. La **ganadería se lleva aparte**: su parte del costo del campo no entra en el costo agrícola (se informa aparte).
- **Pagos del arrendamiento** en la ficha del campo: cada pago se valúa con la cotización **del día del pago** (si es fin de semana o feriado, la del último día hábil). Lo que falta pagar, y el valor estimado de los propios, con la última cotización.
- **Agricultura → Cotizaciones** (nuevo): dólar venta oficial (Banco Nación) y pizarra de Rosario por día. Se intentan traer solas de internet; también se cargan o corrigen a mano (lo cargado a mano no se pisa). La carne, por ahora, a mano.
- La **planilla de carga** y la **exportación de campos** usan los formatos nuevos (hojas «Campos» y «Lotes por campaña»).

## Herramienta: borrar campos para volver a importarlos (FB-075) (2026-10-07)
- Nueva opción **`ERP.bat` → 13 «Borrar campos para volver a importarlos»** (se elige: ERP de esta PC o pruebas online): borra **campos, lotes, siembras, labores, cosechas, gastos agrícolas, usos ganaderos y comisiones agrícolas**. Muestra lo que borra, hace backup verificado, pide escribir BORRAR y lo aplica todo junto o nada.
- Se conserva todo lo demás: viajes, choferes, unidades, liquidaciones, adelantos y cuentas; también ingenieros agrónomos, campañas y cultivos (la importación de campos los vuelve a usar). Los viajes que estaban vinculados a un campo, lote o cosecha se conservan sin ese vínculo.
- No cambia el sistema (no hace falta publicar ni actualizar la versión online para usarla).

## v0.29.0 — Importar adelantos a choferes (FB-074) (2026-10-07)
- **Cuenta corriente / Adelantos → Importar adelantos**: carga masiva desde una planilla (Fecha, Chofer, Importe, Concepto) con vista previa y errores por fila; se guarda todo junto o nada. Los adelantos quedan en la cuenta corriente de cada chofer con su fecha y se descuentan al pagarle.
- No duplica: un adelanto del mismo chofer, con la misma fecha e importe (ya cargado o repetido en el archivo), no se importa.

## v0.28.0 — Importes con formato, menú contraíble y tablero de siembra (FB-067 a FB-070) (2026-10-05)
- **Importes**: al tipear cualquier monto (importes, tarifas, precios, costos, neto, IVA, sueldos, mano de obra…) se ven los **puntos de miles y la coma de los decimales** (ej. 1.234.567,89). El punto del teclado numérico funciona como coma; se pueden pegar números en cualquier formato.
- **Adelantos**: se quitó el campo **medio de pago** (Efectivo / Transferencia / Otro) del formulario; un adelanto se carga con fecha, importe y concepto (FB-069).
- **Agricultura → Tablero de siembra** (nuevo): cómo está conformada la siembra de la campaña (hectáreas y **% de cada cultivo**) y, de cada cultivo, **en qué campos y lotes está sembrado** (hectáreas, % del cultivo y estado de cada lote). Se puede elegir la campaña (FB-070).
- **Cuenta corriente del chofer**: el detalle de adelantos y ajustes muestra solo lo cargado como concepto (sin «Adelanto:», «Ajuste a favor:» ni el medio); el tipo sigue en su columna. El PDF de la cuenta corriente suma la columna «Tipo» (FB-071).
- **Orden de pago a chofer** (pantalla y PDF): sin la columna «Concepto»; cada renglón muestra la **fecha del comprobante** (adelanto, ajuste o liquidación) y el detalle, en orden de fecha. Al pagar, el campo se llama **«Descripción del pago»** y se muestra arriba en la orden (FB-072).
- **Logo en la versión online**: el navegador ya no se queda con el logo viejo guardado (FB-073).
- **Menú lateral**: en la computadora se puede **ocultar** con la flecha «‹» de arriba del menú y volver a mostrar con el botón ☰. Se recuerda en ese navegador.

## v0.27.0 — Colores de la marca en todo el sistema (FB-066) (2026-10-05)
- La paleta del sistema se armó a partir de los dos colores del logo oficial: **verde #2D4505** y **naranja #FF6600**. Formularios, botones, campos, tablas, menú lateral, solapas, gráficos y PDF usan esos tonos (más claros u oscuros del mismo color).
- Etiqueta de versión/entorno en naranja de la marca. Los colores de estado (rojo error, verde correcto, ámbar aviso) se mantienen.
- Gráficos del tablero: verde y naranja de la marca, verificados para daltonismo y contraste.
- Incluye todo lo de v0.26.x (importar viajes, remito por cliente, logo oficial, PDF de liquidación) para la versión online.

## v0.26.3 — PDF de la liquidación (FB-064) (2026-10-04)
- El PDF de la liquidación lleva el **logo** en el encabezado, como el resto de los comprobantes.
- En el listado de viajes muestra solo **origen y destino** (sin número de viaje ni cliente).
- La columna «Tarifa chofer» pasa a **«Monto neto»** (lo que corresponde al chofer por el viaje, sin IVA) y la base muestra el % (ej. «16 %»).
- Columnas más anchas: los totales de millones entran completos en una sola línea.
- La liquidación (pantalla y PDF) ya **no muestra adelantos, adicionales ni descuentos**: se cargan en la cuenta corriente del chofer (adelantos y ajustes) y su detalle aparece en la **orden de pago**. La liquidación queda con el sueldo fijo (si corresponde), la comisión por viajes y los viáticos de los viajes; las líneas en cero no se muestran (FB-065).

## v0.26.2 — Logo oficial de Campo Fértil (FB-063) (2026-10-04)
- Se reemplazó el logo por el **oficial** (archivo vectorial de la empresa): hoja verde, «CAMPO FERTIL» y la línea naranja. Versión verde (inicio de sesión y PDF), versión blanca (menú lateral) e ícono del navegador.
- En los PDF (liquidaciones, adelantos, pagos, cuenta corriente, órdenes de compra, reportes) el logo se ajusta a su lugar sin pisar el título.

## v0.26.1 — Importar viajes: remito repetido por cliente (FB-062) (2026-10-04)
- Al importar viajes, un N° de carta de porte o remito se toma como repetido **solo si ya está cargado para el mismo cliente** (o se repite en el archivo con el mismo cliente): esa fila da error y no se importa. El mismo número con otro cliente se importa normalmente.

## v0.26.0 — Importar viajes ya realizados (FB-061) (2026-10-04)
- **Viajes → Importar viajes**: carga desde la planilla de la empresa (Fecha, Cereal, Origen, Destino, Cliente, Kilómetros, Carta de porte, Kilos de descarga, Tarifa $/t, Chofer). Vista previa con errores y avisos por fila; se guarda todo junto o nada.
- Origen, destino y kilómetros son opcionales («Origen/Destino sin especificar»). La unidad se toma del chofer: con unidad el viaje entra Finalizado (listo para liquidar); sin unidad queda Pendiente hasta asignarla.
- Importe = toneladas × tarifa; al chofer se le toma la misma tarifa y su comisión es el % de su ficha. Clientes, cereales y lugares nuevos se crean marcados para completar. Una carta de porte ya cargada (o un viaje sin carta con igual fecha, chofer y toneladas) no se vuelve a importar.
- Liquidaciones, adelantos y pagos de esos meses se registran con sus fechas reales: la liquidación toma el período Desde/Hasta; adelantos y pagos tienen su campo Fecha.

## Herramienta: limpiar las pruebas online (FB-060) (2026-10-04)
- Nueva opción **`ERP.bat` → 12 «Limpiar las pruebas online»**: deja solo choferes, unidades (tractores, acoplados, maquinaria) y campos con sus lotes, más usuarios, configuración y listas del sistema; borra todos los movimientos (viajes, liquidaciones, pagos, facturas, cobranzas, caja y banco, compras, stock, combustible, mantenimientos, cubiertas, agricultura) y los clientes, proveedores, tarifas y artículos.
- Antes muestra cuánto se borra de cada cosa, hace un backup de seguridad verificado y pide escribir BORRAR. Todo o nada; las numeraciones de lo borrado vuelven a 1; queda registrado en la auditoría. No cambia la aplicación (no hace falta publicar).

## v0.25.2 — Pruebas online: etiqueta del entorno y Dashboard (FB-058) (2026-09-29)
- En las pruebas online la etiqueta decía «Desarrollo»: ahora dice **PRUEBAS ONLINE** (y los archivos adjuntos quedan deshabilitados ahí, como estaba previsto).
- El Dashboard fallaba en las pruebas online por demora: los 12 meses del gráfico y los resultados de agricultura ahora se calculan a la vez, y la base online debe estar en la misma región que Netlify. En la PC también carga más rápido.
- `ERP.bat` → 10 / 11 (backup y restauración de la base online): se adaptan solos a la versión de PostgreSQL de la base online (17 o 18) y, si algo falla, muestran el motivo (sin mostrar la dirección ni la contraseña).

## v0.25.1 — Corrección de la primera publicación online (FB-057) (2026-09-29)
- La publicación en Netlify fallaba al compilar si la base todavía no estaba configurada: ahora la conexión se abre recién al usarse. Sin cambios para el uso local.

## v0.25.0 — Dos entornos: LOCAL y PRUEBAS ONLINE (Netlify + Neon), sin depender de proveedores (FB-055, FB-056) (2026-09-29)
- **Pruebas online preparadas** con la misma aplicación (una sola base de código): Netlify compila y publica el ERP en una dirección `*.netlify.app`, con la base PostgreSQL en Neon. Al publicar se aplican las migraciones (nunca se resetea) y, si la base está vacía, se cargan datos demo.
- **Ahorro de créditos de Netlify**: no se publica si solo cambió documentación o lanzadores; la versión online "oficial" solo se publica con una versión nueva; los cambios se prueban antes en vistas previas. Registro en `docs/netlify-consumo.md`.
- **Usuarios demo por rol** (administrador, administración, logística, campo y consulta, `@demo.erp`) y botón **«Regenerar datos demo»** en Configuración (borra solo lo demo y lo vuelve a cargar; lo real no se toca).
- **Corrección**: «Cargar datos demo» fallaba desde que el estado del viaje es automático.
- **Backups de las pruebas online** desde la PC: `ERP.bat` → **10** (backup) y **11** (restaurar, con backup previo y confirmación). La dirección de la base online se pide una sola vez y queda solo en esta PC.
- **Backups portables** para cualquier PostgreSQL (`scripts/db/backup-db.sh` y `restore-db.sh`), para el futuro VPS.
- El entorno local se muestra como **LOCAL**; el online, como **PRUEBAS ONLINE**.
- En las pruebas online no se guardan archivos adjuntos (se habilitarán con almacenamiento externo).
- Base de datos: **sin migración**.

## v0.24.0 — Columnas y vistas en todas las pantallas, retorno automático y corrección de hectáreas de campos (FB-043 a FB-051) (2026-09-28)
- **Columnas y vistas (en todas las pantallas de listado)**: botón **«Columnas»** para mostrar, ocultar y reordenar columnas (hay columnas nuevas para agregar, por ejemplo producto, CTG/remito, tarifa del chofer, comisión); tocando el título se **ordena** de mayor a menor o de menor a mayor; los **títulos quedan fijos** al bajar. **«Guardar vista»** guarda columnas, orden y filtros con un nombre; se puede elegir **«Abrir siempre con esta vista»**; el administrador puede **compartir** una vista con todos. Cada usuario tiene las suyas.
- **Reportes** (ej. Ocupación del campo): títulos fijos y orden por cualquier columna.
- **Hectáreas de los campos**: al importar, si cada lote repite el mismo número (el total del campo), se toma como **superficie del campo** y no se suma lote por lote. Columnas **«Ha campo»** y **«Ha lote»** en el archivo de campos. En Campos y lotes aparece **«Corregir superficies»** para arreglar lo que ya se importó con ese error.
- **Labores**: guía «¿Qué se carga en una labor?» con ejemplo y ayudas en cada campo.
- **Viaje con retorno**: al guardar con «tiene retorno: Sí» se **crea solo el viaje de retorno** (origen: el destino de la ida o el elegido; destino: el elegido; mismo equipo y chofer) en **Pendiente**; pasa a **En viaje** al cargarle las toneladas de origen y se **finaliza** con las de descarga. Hay que completarle cliente, carga y tarifas. Si se cancela, la ida queda con **«Retorno anulado»** (en el tablero y en la ficha).
- **Tarifa del chofer**: no puede ser mayor que la del cliente (no se guarda el viaje).
- **Facturación**: al elegir los viajes y en la factura se ve **CTG/RTO, Origen/Destino, Cant. descarga, Tarifa e Importe sin IVA**.
- **Menú**: «Contraer todo» también pliega la sección actual. Liquidaciones, Adelantos y Órdenes de pago salen del menú: se abren desde la **Cuenta corriente de choferes**.
- **Mercadería propia**: en el viaje se elige **Campo · lote** y se trae la **cosecha activa** de ese lote.
- **Campo Fértil SRL (propia empresa)**: sus viajes **no se facturan**: no aparecen para facturar ni como pendientes, no suman como ingreso y su costo queda como gasto de **movimiento interno**. En la ficha del cliente está la marca «Es la propia empresa»; Campo Fértil SRL queda marcado solo al actualizar.
- **Cuenta corriente de choferes**: sin los indicadores de arriba.
- Base de datos: migraciones **aditivas** (tablas de vistas; lote en el viaje; marca de propia empresa en clientes). No se pierde nada.

## v0.23.0 — Revisar y aprobar liquidaciones, retornos y cuenta corriente en una sola pantalla (FB-039 a FB-042) (2026-09-28)
- **Guardar un viaje vuelve a la lista de Viajes**, con un aviso del número y el estado en que quedó.
- **Viaje de retorno**: sale con el mismo equipo y chofer aunque la ida todavía esté en viaje. Queda **Pendiente hasta que se cargan sus toneladas de origen**, pasa a **En viaje** con ellas y se **finaliza recién con sus toneladas de descarga**. La ida también se finaliza solo con su descarga. El camión y el acoplado siguen **En viaje** hasta que termina el último de los dos; el tablero de transporte muestra «Retorno: esperando carga».
- **Liquidaciones: revisar y aprobar son permisos distintos**. Permiso nuevo **«Revisar»**. Logística puede revisar; aprobar queda para quien tenga «Aprobar» (Administración y el Administrador). **Solo las liquidaciones aprobadas se pueden pagar**: las revisadas ya figuran en la cuenta corriente, esperando la aprobación. Quien puede aprobar ve una alerta con las revisadas pendientes.
- **Cuenta corriente de choferes en una sola pantalla**: a la izquierda la lista de choferes con su saldo; al tildar uno, su cuenta corriente aparece al costado, con los botones **Liquidación, Adelanto, Pago y Ajuste**. Los enlaces anteriores a la cuenta de un chofer siguen funcionando.
- Base de datos: **sin migración**. El permiso nuevo se agrega solo al actualizar.

## v0.22.0 — Retorno previsto del viaje, botones de guardar fijos y facturación por fecha de factura (FB-036, FB-037, FB-038) (2026-09-28)
- **Retorno al cargar el viaje**: antes de guardar, el viaje pregunta **¿tiene retorno?** (obligatorio). Si tiene, se indica el **origen** (por defecto el destino del viaje, se puede cambiar) y el **destino** del retorno. Al tocar «Cargar viaje de retorno», el nuevo viaje ya viene con ese origen y destino.
- **Tablero de transporte**: el estado de los camiones muestra **Unidad (tractor + acoplado) / Estado / Viaje / Recorrido / Cliente / Chofer / Retorno (origen → destino)**.
- **Botón de guardar siempre a mano**: en los formularios la barra con «Guardar» queda **fija al pie de la pantalla** mientras se completa (fichas, viajes, órdenes de compra, labores, gastos, facturas, cobranzas y pagos, usuarios, mantenimiento, recepciones y liquidaciones).
- **Facturación por fecha de factura**: el indicador del Dashboard pasa a «Facturado en el mes»: neto de las facturas y notas de débito emitidas en el mes, menos las notas de crédito. En el tablero de transporte, «Facturados» cuenta los viajes cuya factura es del período, y «Pendientes de facturar» todos los finalizados sin factura hasta la fecha elegida.
- Base de datos: migración **aditiva** (origen y destino del retorno en viajes).

## v0.21.0 — Cuenta corriente con liquidación, adelanto y pago; actualizaciones más rápidas (FB-034, FB-035) (2026-09-28)
- **Liquidaciones revisadas en la cuenta corriente**: apenas se marca como revisada, la liquidación suma en la cuenta corriente del chofer y se puede pagar (al pagarla queda Pagada; no hace falta aprobarla antes).
- **Todo en la misma pantalla** de la cuenta corriente del chofer: **1. Liquidación** (cuántos viajes finalizados faltan liquidar y la comisión estimada, botón **«Hacer la liquidación»** y las que están en borrador), **2. Adelanto** (se carga ahí mismo) y **3. Pago**.
- **Actualizar el ERP es más rápido**: la construcción guarda la caché de compilación y de paquetes entre una versión y otra, y si una versión solo cambia documentación no se vuelve a compilar. En la máquina de pruebas: con cambios de código, de 62 a 27 segundos; solo documentación, de 62 a 1 segundo. La primera actualización con esta versión tarda lo de siempre (arma la caché).

## v0.20.0 — Cuenta corriente de choferes, órdenes de pago y talonarios (FB-030) (2026-09-27)
- **Sección Choferes** en el menú: Choferes, **Cuenta corriente**, Liquidaciones, Adelantos y **Órdenes de pago**.
- **Cuenta corriente de cada chofer**: extracto con saldo acumulado — suman las **liquidaciones aprobadas** y los **ajustes a favor**; restan los **adelantos**, los **ajustes en contra** y los **pagos**. Filtro por fechas (con saldo anterior) y descarga en **PDF**. El listado muestra el saldo de todos los choferes.
- **Ajustes** (los carga Administración): a favor o en contra del chofer, con concepto, número propio y PDF; se anulan con motivo.
- **Los adelantos ya no se descuentan en la liquidación**: quedan en la cuenta corriente y se descuentan al pagar.
- **Pagar eligiendo qué se paga**: en la cuenta corriente se marcan las liquidaciones y ajustes a pagar y los adelantos a descontar; el total se ve al instante. Se registra la **orden de pago** (fecha, medio y, si se elige, la caja o banco de donde sale), con **PDF para firmar**. Las liquidaciones incluidas quedan Pagadas. Anular la orden de pago devuelve todo a pendiente y anula el movimiento de caja/banco.
- **Talonarios** (Configuración → Talonarios): numeración propia y correlativa para liquidación (L), adelanto (A), ajuste (AJ), orden de pago a chofer (OPC), orden de compra (OC), recepción (REC), recibo de cobranza (RC) y orden de pago a proveedor (OP). Continúan la numeración que ya había; se puede adelantar el próximo número pero nunca repetir uno usado. Las facturas siguen con su numeración por punto de venta.
- En la liquidación ya no está «Registrar pago»: las aprobadas se pagan desde la cuenta corriente. Las liquidaciones pagadas antes siguen contando su pago en la cuenta corriente.
- Base de datos: migración **aditiva** (tablas de talonarios, ajustes y órdenes de pago; columnas nuevas opcionales). Numera los adelantos ya cargados. No se pierde nada.

## v0.19.0 — Tarifa del chofer como monto; el % de comisión se aplica en la liquidación (FB-033) (2026-09-27)
- En el viaje, **Tarifa chofer** se carga como **monto**: $ por tonelada o $ por viaje (neto, sin IVA). Se sugiere la del último viaje del chofer en ese recorrido o, si no hay, la del cliente.
- La **comisión** es el **% de comisión de la ficha del chofer aplicado sobre ese monto**, y se calcula **en la liquidación** (al crearla y con «Actualizar montos»). En el viaje se ve como *estimada*.
- La liquidación muestra la **tarifa chofer neta (base)** de cada viaje, el % y la comisión, y avisa si el chofer no tiene % cargado.
- Los viajes cargados antes de esta versión conservan el cálculo que tenían. Al editarlos se pasan al nuevo modelo.
- Base de datos: migración **aditiva** (tres columnas nuevas en viajes). No se pierde nada.

## v0.18.0 — Viaje con estado automático y tablero de transporte (FB-031, FB-032) (2026-09-27)
- **Estado automático del viaje**: al guardar, sin equipo queda *Pendiente*; con equipo y chofer (o fletero) queda **En viaje** y el tractor y el acoplado también; al cargar las **toneladas de descarga en destino** queda **Finalizado** y el tractor y el acoplado vuelven a **Disponible** (si faltan las toneladas de origen, las pide). Si se cambia el equipo, el anterior queda libre.
- En la ficha del viaje se quitó el **resumen económico** y el bloque **«Avanzar el viaje»**; los montos clave (facturación neta y con IVA, comisión del chofer o importe del fletero) pasan a *Datos del viaje*. Cancelar sigue disponible al final.
- **Tablero de transporte** (Transporte → Tablero de transporte), por rango de fechas: estado de cada camión hoy (*Disponible* o *En viaje* con origen → destino, cliente y chofer), fletes del período (cantidad, toneladas y facturación neta), **a quién se viaja más**, **retornos** (cuáles tuvieron y cuáles no), **facturados** y **pendientes de facturar** con su detalle.

## v0.17.0 — Actualizar montos de la liquidación, neto / con IVA y comisión solo por % del chofer (FB-028, FB-029) (2026-09-27)
- **Actualizar montos** (liquidación en Borrador): si después de crearla cargaste o cambiaste el **% de comisión** o el **sueldo fijo** del chofer, o hay viajes o adelantos nuevos del período, un clic recalcula todo. Cada viaje que cambia queda en la auditoría. Revisada: volver a Borrador; aprobada o pagada no cambia. Las facturas ya emitidas no se recalculan.
- **Neto y con IVA**: la facturación y las tarifas del viaje son **netas (sin IVA)** y así se indica en el viaje, el listado, el formulario, la liquidación y la exportación; la **comisión del chofer se calcula sobre el neto**. El viaje muestra además el **total al cliente con IVA** y el **total a pagar al fletero con IVA** (sin IVA si el fletero es monotributista o exento). La alícuota es la de fletes de Parámetros (21 %). La exportación suma columnas «con IVA».
- **Sin reglas de comisión de choferes**: la comisión es el **% de la ficha del chofer** (si no tiene, se propone la de su último viaje). Se quitó el menú «Reglas de comisión» y su hoja de la planilla de carga; las reglas que había quedan guardadas sin usarse.

## v0.16.0 — Revisión visual, menú plegable, CTG / remito y viajes de ejemplo (FB-025, FB-026, FB-027) (2026-09-27)
- **Letras un poco más grandes** en todo el sistema (todo escala en proporción; se revisaron las 49 pantallas en escritorio y celular sin desbordes).
- **Logo del menú corregido**: la hoja verde se veía blanca y cortada; ahora se ve en color, como el original, con las letras en blanco.
- **Menú izquierdo con secciones plegables**: tocando el título (Transporte, Agricultura…) se contrae o expande; arriba, «Contraer todo / Expandir todo». Se recuerda en ese navegador y la sección de la pantalla en la que estás siempre queda abierta.
- **Revisión con la lista de control**: se ve dónde está parado el teclado (Tab), todo lo que se puede tocar muestra la mano, se respetan los equipos con animaciones desactivadas, textos grises más legibles y el botón del menú en celular con ícono propio. Los colores y la marca no cambian.
- **CTG / N° de remito en el viaje**: campo nuevo para tipear el número de la carta de porte (CTG) o del remito. Se ve en la ficha y en el listado, se puede **buscar por ese número** y sale en la exportación.
- **Viajes de ejemplo** (Configuración): ahora funcionan aunque no haya equipos (tractor + acoplado) armados —usan los tractores y acoplados cargados— y cada viaje trae un CTG de ejemplo. Sirven para probar las liquidaciones de choferes; se eliminan con el mismo botón.
- Base de datos: migración **aditiva** (una columna opcional en viajes). No se pierde nada.

## v0.15.0 — Planilla de carga con lo ya cargado (FB-024) (2026-09-27)
- La **planilla de carga** trae ahora en cada hoja **todo lo que ya está cargado** en el ERP (clientes, proveedores, choferes, tractores y acoplados, equipos, maquinaria, orígenes y destinos, artículos, depósitos, cajas y bancos, reglas de comisión y documentación), no solo los títulos.
- Las celdas de datos **obligatorios o importantes que faltan** salen en **amarillo**, y la última columna **«Le falta»** resume lo pendiente de cada ficha (incluida la documentación de tractores y acoplados).
- **Importar reconoce lo ya cargado** (por patente, CUIT/CUIL o nombre) y **solo completa los datos vacíos**: nunca pisa un dato cargado ni duplica el registro. Los datos viejos del resto de la ficha no traban la importación.
- La vista previa dice fila por fila **qué se hace** (nuevo, ya cargado: completa…, ya cargado: sin cambios) y avisa si el archivo trae un valor distinto al cargado (no se cambia: se corrige en la ficha). Para completar registros hace falta el permiso de editar.

## v0.14.0 — Planilla de carga en Excel (FB-023) (2026-09-27)
- **Planilla de carga** (Configuración → “Descargar planilla de carga”, o el enlace en cada pantalla de Importar): un solo archivo de Excel para que la empresa complete todo lo pendiente. Trae una hoja de **Instrucciones**, una hoja por cada dato a cargar (Campos y lotes, Ingenieros agrónomos, Clientes, Proveedores, Choferes, Tractores y acoplados, Equipos, Maquinaria, Orígenes y destinos, Artículos, Depósitos, Cajas y bancos, Reglas de comisión de choferes, Documentación) con los mismos títulos que la importación, **listas desplegables** con los datos reales del ERP (cultivos, agrónomos, clientes, estados, opciones…) y la hoja **Fichas incompletas** con lo ya cargado que tiene datos faltantes.
- La hoja **Campos y lotes** viene completada con lo que ya está en el ERP: se agregan filas con los lotes que faltan y al reimportar no se duplica nada.
- Para importar se sube **el mismo archivo** en cada módulo: el ERP toma solo la hoja que corresponde (ej. en Proveedores → Importar lee la hoja «Proveedores»). Si la hoja no está, lo avisa. La fila gris de ayuda se ignora y los errores indican el número de fila real del Excel.
- Sin cambios en la base de datos ni dependencias nuevas.

## v0.13.0 — Reporte de ocupación de campos (FB-022) (2026-09-27)
- Reporte **Ocupación de campos** (Reportes → Agricultura, o el botón “Ocupación de campos” en Campos y lotes): por campo, a la fecha que elijas, la superficie, cuánto está **sembrado** y cuánto **con ganado** (en ha y %), el **% ocupado**, lo **disponible** (ha y %), si es propio o arrendado y el **ingeniero agrónomo** a cargo. Totales generales, filtros por campo e ingeniero, descarga en Excel (CSV) y PDF.
- Reporte **Ocupación por lote**: cada lote con sus cultivos, ganado, hectáreas disponibles, % ocupado y la próxima fecha en que se libera.
- Si la superficie cargada del campo no coincide con la suma de sus lotes, el reporte lo avisa. Al importar lotes nuevos en un campo cuya superficie era la suma de sus lotes, esa superficie se actualiza sola.

## v0.12.2 — Propio o arrendado en la importación de campos (FB-021) (2026-09-27)
- El archivo de **Exportar / Importar** campos y lotes incluye ahora **Propio / arrendado**, **Propietario** y **Vencimiento contrato**. Se acepta “Propio”, “Arrendado” o “Alquilado”. Si el mismo campo trae valores distintos en el archivo, vale la última fila.
- En la ficha del campo (sección Contrato) la opción se muestra como “Arrendado (alquilado)”.
- Un campo arrendado sin vencimiento del contrato queda marcado para completar.

## v0.12.1 — Exportar campos y lotes para completarlos (FB-020) (2026-09-27)
- **Exportar** en Campos y lotes descarga ahora un archivo con el mismo formato que la importación: una fila por lote (y por cultivo del ciclo), con hectáreas, ubicación, cultivo, campaña, ganado de hoy e ingeniero agrónomo. Los campos sin lotes salen en una fila con el lote vacío.
- Ese archivo se completa en Excel (agregando filas con los lotes que faltan) y se vuelve a subir en **Importar**: lo que ya existe no se duplica y solo se completan los datos vacíos. Una fila sin lote actualiza solo los datos del campo (y sus hectáreas, si el campo no las tenía).
- Al reimportar, un cultivo ya cargado en el lote en cualquier campaña del mismo ciclo (también la campaña general, ej. “2026/2027”) no se vuelve a crear.

## v0.12.0 — Uso de los lotes por período y ficha del campo reordenada (FB-018, FB-019) (2026-09-27)
- **Ficha del campo**: primero los datos del campo, después “Agregar lote” y la lista de lotes.
- **El destino del lote cambia con el tiempo**: el ganado se carga con fecha desde y (cuando se sabe) la fecha en que libera el lote; cada cultivo ocupa el lote desde la siembra hasta que lo libera (fecha estimada o fin real de cosecha). Ejemplo: El Rincon 8 con ganado hasta el 15/01 y soja desde el 20/01, o trigo y después soja de segunda en el mismo ciclo.
- El sistema controla que **en cada momento** lo sembrado más el ganado no supere las hectáreas del lote y, si no entra, dice en qué fecha y con qué se superpone.
- Al registrar una cosecha se puede indicar **“terminó la cosecha”**: la siembra queda cosechada y el lote libre desde ese día.
- Cada lote muestra su uso de hoy (cultivos, ganado, libres), el ganado con sus fechas (terminar, cambiar fecha o anular) y el período de cada cultivo.
- **Alertas** nuevas: ganado que terminó y no hay un cultivo cargado después; siembra planificada cuya fecha ya pasó.
- La importación de campos y lotes carga el ganado desde el día de la importación (o desde una columna “Desde”).
- Base de datos: migración aditiva. Las hectáreas con ganado ya cargadas pasan a un período de ganado desde el día de la actualización, sin fecha de fin (no se pierde nada).

## v0.11.0 — Campos y lotes masivos, ganado e ingenieros agrónomos (FB-017) (2026-09-27)
- **Importar campos y lotes** (Campos y lotes → Importar): acepta la planilla habitual tal cual, aunque haya columnas sin título. “EL RINCON 1…8” se carga como el campo *El Rincon* con los lotes 1 a 8; las hectáreas, la ubicación y el ingeniero agrónomo se asignan solos; el cultivo (ej. TRIGO) queda sembrado en la campaña “Trigo 2026/2027” y “GANADO” marca las hectáreas ganaderas del lote. Si falta algún dato igual se importa y la ficha queda **para completar** (aparece en Alertas). Si el campo o el lote ya existen, solo se completan los datos vacíos; volver a importar el mismo archivo no duplica nada.
- **Ganado en los lotes**: cada lote puede tener hectáreas con ganado además de cultivos. Esas hectáreas no se pueden sembrar y se muestran en la ficha del campo.
- **Ingenieros agrónomos** (Agricultura → Ingenieros agrónomos): se asignan por campo. Las reglas de comisión agrícola pueden ser de un agrónomo y en **Comisiones agrícolas → “Calcular comisiones de agrónomos”** se calculan de una vez las de todas las siembras cosechadas de sus campos (sin duplicar), con el resumen por agrónomo.
- Las hectáreas del campo y del lote pasan a ser opcionales (se completan después).
- Base de datos: migración aditiva (tabla de agrónomos y columnas nuevas; no modifica datos).

## v0.10.1 — Viajes de ejemplo para ver comisiones (FB-016) (2026-09-27)
- **Configuración → Viajes de ejemplo**: genera 4 viajes finalizados por chofer (últimos 40 días) con los choferes, equipos, clientes y orígenes/destinos ya cargados. La comisión se calcula con la regla de comisión, el % de la ficha o la modalidad de cada chofer (los de sueldo fijo quedan sin comisión por viaje). Se pueden ver en Viajes y liquidar en Liquidaciones.
- Quedan marcados **[EJEMPLO]**, no cambian el estado de los camiones y se eliminan con el botón "Eliminar viajes de ejemplo" (si se liquidaron, primero hay que anular esa liquidación). No tocan ningún otro dato.

## v0.10.0 — Etapa 10: optimización, seguridad y backups (2026-09-27)
- **Backups automáticos diarios**: el ERP hace solo un backup por día (si la PC estuvo apagada, apenas se prende), lo verifica, guarda los últimos 14 y, si se indica una carpeta de OneDrive o Google Drive (`BACKUP_COPIA_DIR`), deja allí una copia para tenerla fuera de la PC. Los backups manuales y los previos a actualizar no se tocan.
- **Configuración → Backups**: estado del último backup, del automático y de la copia externa, lista de backups y descarga (solo administradores, queda auditada). Alerta si no hay backup en 48 horas o si el automático falla; también lo informa DIAGNOSTICAR ERP.
- **Mi cuenta** (clic en tu nombre, arriba a la derecha): cambiar tu contraseña y ver/cerrar tus sesiones abiertas en otros dispositivos.
- **Seguridad**: límite de intentos fallidos por conexión (además del bloqueo por usuario), ingresos fallidos registrados en la auditoría, encabezados de seguridad del navegador (CSP, permisos de cámara/ubicación desactivados), revisión automática que exige permisos en todas las acciones y descargas.
- **Auditoría**: filtros por fechas, usuario, módulo, operación y N° de registro; filtro "solo seguridad"; nombres de operación en español; exportación a CSV. Acceso también desde Configuración.
- **Rendimiento**: índices nuevos en la base para búsquedas por fecha, cliente, chofer, proveedor y viaje. Probado con 5 años de datos simulados (7.800 viajes, 15.000 cargas): dashboard, rentabilidad y reportes responden en menos de 0,6 s.
- **Uso en celular y detalles**: los campos ya no hacen zoom en el iPhone al tocarlos, filtros que se acomodan en pantallas chicas, aviso de "cargando" al cambiar de pantalla, pantallas claras de error y de "página no encontrada".
- Base de datos: migración que solo agrega índices (sin cambios en los datos).

## v0.9.0 — Etapa 9: dashboard y reportes (2026-09-27)
- **Dashboard ejecutivo**: resultado del mes de todas las áreas, ingresos y costos con variación contra el mes anterior, gráfico de ingresos y costos de los últimos 12 meses y gráfico de resultado por mes (con tabla de datos), y bloques de Transporte, Agricultura, Finanzas, Compras y stock y las alertas más importantes. Cada bloque se ve solo con el permiso de su módulo.
- **Centro de alertas** (menú → Alertas): vencimientos y documentos, mantenimiento, cubiertas (por km o paradas demasiado tiempo), flota, retornos, liquidaciones, stock y compras, cobros vencidos por cliente, pagos que vencen, fichas incompletas; con nivel (crítica, alta, media, aviso), filtro por categoría y enlace a cada caso.
- **Reportes** (menú → Reportes): 18 reportes con filtros (fechas, campaña, campo, lote, cultivo, cliente, proveedor, camión, chofer, viaje), vista en pantalla con totales y descarga en **Excel (CSV)** y **PDF**: viajes, rentabilidad por camión/cliente/chofer/circuito/fletero/viaje, comparativo mensual, resultados agrícolas por lote, comparativo entre campañas, combustible, mantenimientos, órdenes de compra, stock valorizado, cuentas corrientes y deuda por antigüedad de clientes y proveedores.
- Permisos nuevos: **reportes.ver** y **reportes.exportar** (cada reporte exige además el permiso de su módulo). Parámetro nuevo: km de revisión de cubiertas (80.000).
- Sin cambios en la base de datos (no hay migración).

## v0.8.1 — Actualización tolerante a cortes de Internet (FB-015) (2026-09-27)
- ACTUALIZAR ERP e INICIAR ERP reintentan la construcción (hasta 3 veces, con espera) cuando falla la conexión con Docker Hub o npm.
- Si Docker Hub sigue sin responder y la imagen base ya está en la PC, se construye con ella sin consultar Internet.
- Ya no se fuerza la descarga de la imagen base en cada actualización.
- El mensaje de error indica claramente cuando el problema es la conexión.

## v0.8.0 — Etapa 8: costos y rentabilidad (2026-09-26)
- Nueva sección **Costos → Rentabilidad** para cualquier período (este mes, mes anterior, 90 días, año o fechas a elección):
  - **Estado de resultados** por área (Transporte, Agricultura, Estructura) sin duplicaciones, con la explicación de cómo se calcula.
  - **Camiones**: ingresos − chofer, combustible, peajes y gastos de viaje, mantenimiento, cubiertas, seguros e impuestos, otros; margen, costo/km, ingreso/km, días trabajando y parado, % productivo. Cada camión se abre con el detalle (viajes, cargas, mantenimientos, gastos, cubiertas).
  - **Choferes, clientes, circuitos, fleteros y viajes** con costo directo, costo completo (sueldo y costos del camión repartidos) y margen.
  - Exportación a CSV.
- **Resultados agrícolas** suman la **maquinaria propia** (por ha trabajada).
- **Centros de costo configurables**; facturas de proveedores marcables como **gasto de estructura**; centro de costo en los gastos de caja.
- **Liquidaciones**: al pagarlas se elige la caja o banco y el pago queda registrado en tesorería.
- Dashboard: resultado del mes, resultado de transporte y agricultura, camión más y menos rentable.
- Base de datos: migración aditiva (sin pérdida de datos).

## v0.7.0 — Etapa 7: finanzas (2026-09-26)
- **Facturación**: facturas, notas de débito y de crédito a clientes. Se tildan los viajes finalizados sin facturar (cada viaje se factura una sola vez) y se agregan otros conceptos; letra según la condición fiscal, numeración automática o el número de ARCA, IVA y percepciones.
- **Cobranzas** con varios medios (transferencia, efectivo, cheque, e-cheq, retenciones…), imputación parcial a facturas o automática (de la más vieja a la más nueva), saldo a cuenta que se imputa después y anulación (cheque rechazado).
- **Facturas de proveedores** vinculables a las órdenes de compra (se propone el neto y el IVA de la orden) y **pagos** con los mismos medios e imputación parcial o anticipos.
- **Cuentas corrientes** de clientes y proveedores: saldo anterior + débitos − créditos = saldo actual por período, comprobantes pendientes y deuda por antigüedad (a vencer, 1–30, 31–60, 61–90, +90 días).
- **Caja y bancos**: saldos por cuenta, movimientos automáticos de cobranzas y pagos, transferencias, gastos e ingresos directos, cheques por cobrar.
- Dashboard: cuentas por cobrar y por pagar reales, caja y bancos, alertas de facturas vencidas y pagos a vencer. La ficha del cliente muestra su saldo y los viajes sin facturar; el viaje muestra su factura; la orden de compra, sus facturas.
- Facturación electrónica ARCA: preparada, sin conexión todavía.
- Base de datos: migración aditiva (sin pérdida de datos).

## v0.6.0 — Etapa 6: compras y stock (2026-09-26)
- **Órdenes de compra** con numeración automática (OC-00001): borrador → solicitada → aprobada → emitida → parcialmente recibida → recibida (o cancelada), con historial y PDF para el proveedor. Buscador de proveedor y artículos, último precio pagado sugerido, IVA por alícuota, centro de costo y equipo o campo de destino.
- **Recepción** total o parcial: el stock sube recién al recibir, al precio de la orden. No deja recibir de más. Lote y vencimiento para insumos.
- **Cubiertas compradas**: al recibirlas se crea cada cubierta con su código, costo y la orden de la que vino.
- **Qué comprar**: artículos por debajo del mínimo contando lo ya pedido, con botón para armar la orden.
- **Stock**: transferencias entre depósitos, bajas con motivo, columna “Pedido”, filtro por tipo de movimiento y enlace de cada ingreso a su orden de compra. El ingreso directo queda para compras sin orden.
- Catálogo único de **Artículos** (insumos, repuestos, cubiertas, otros) y **Depósitos** en el menú **Compras y stock**, junto con Proveedores (su ficha muestra sus órdenes).
- Dashboard: compras para aprobar, por recibir, comprometido, entregas atrasadas y artículos para comprar.
- Base de datos: migración aditiva (sin pérdida de datos).

## v0.5.5 — Control de flota en el menú (FB-014) (2026-09-26)
- **Combustible, Mantenimiento, Cubiertas, Vencimientos y Gastos de flota** son ítems propios del menú (como Choferes); Flota queda con Equipos, Tractores y acoplados y Maquinaria.
- El menú marca solo el ítem en el que se está.

## v0.5.4 — Patentes en equipos y viajes (FB-013) (2026-09-26)
- En el maestro de **Equipos** el tractor y el acoplado se muestran solo con su **patente** (sin el interno).
- En **Viajes** el equipo se elige como “UNIDAD 5 - AF500KD + AF631BN”; el listado, la ficha del viaje, la exportación y la app del chofer también muestran patentes.

## v0.5.3 — Flota reorganizada (FB-012) (2026-09-26)
- Solapas de Flota: **Equipos**, **Tractores y acoplados** (juntos en un solo listado, con su tipo) y **Maquinaria**; debajo, **Combustible, Mantenimiento, Cubiertas, Vencimientos y Gastos**.
- **Choferes** pasa a ser un ítem propio del menú (fuera de Flota).
- La **documentación** está dentro de la ficha de cada tractor, acoplado o máquina: se pueden cargar varios documentos por equipo (el más reciente de cada tipo es el vigente; los anteriores quedan como historial).

## v0.5.2 — Viajes más ágiles y fichas editables (FB-011) (2026-09-26)
- **Buscador en todos los campos del viaje**: se escribe y aparecen las opciones (cliente, producto, origen, destino, campo, cosecha, equipo, chofer, fletero).
- **Alta en el momento** de un cliente, producto u origen/destino que no existe; queda marcado en su maestro como **ficha incompleta** (y en el Dashboard) hasta que el responsable la complete y la guarde.
- Clientes (sin CUIT, condición fiscal o localidad) y orígenes/destinos (sin provincia) muestran la ficha como incompleta, sin impedir usarlos.
- **Equipo ↔ chofer**: al elegir el equipo se propone su chofer; al elegir el chofer se propone su equipo.
- **Toneladas** con 2 decimales en pantalla y hasta 4 al cargarlas; la diferencia se muestra solo en toneladas.
- **Choferes**: la ficha se puede editar siempre (valores de listas de versiones anteriores y la falta del sueldo fijo ya no bloquean el guardado; el sueldo faltante se avisa).
- Base de datos: migración que solo amplía las toneladas a 4 decimales y agrega la marca “revisar” (sin pérdida de datos).

## v0.5.1 — Tractores y acoplados: carga más simple (FB-010) (2026-09-26)
- Obligatorios solo **patente, marca, modelo, año y estado**. El chofer habitual es opcional; el **interno** (C-001, A-001…) y el **tipo** se completan solos si quedan vacíos.
- **Ficha incompleta**: si falta chofer habitual, kilómetros, armar el equipo (tractor + acoplado), seguro o VTV, se marca en el listado (columna “Ficha”), en la ficha y en el Dashboard, sin impedir guardar ni usar el vehículo.
- **Importar tractores y acoplados desde un solo archivo** (columna “Tipo de vehículo”: Tractor o Acoplado), con plantilla propia.
- El año se muestra sin punto de miles.

## v0.5.0 — Etapa 5: flota (2026-09-26)
- Todo dentro de **Flota**, con solapas nuevas: Combustible, Mantenimiento, Cubiertas, Documentación, Vencimientos y Gastos.
- **Combustible**: carga con litros, precio, km u horas y tanque lleno; imputable a un viaje o a una labor; consumo por equipo (km/l, l/100 km, $/km) con alerta de consumo anormal. El chofer carga desde el celular.
- **Mantenimiento** preventivo y correctivo con repuestos que salen del stock (nuevo catálogo **Repuestos**), mano de obra, taller y próximo service por fecha, km u horas.
- **Cubiertas** con código propio: alta por cantidad, instalación por posición, retiro con km, reparación, recapado, baja, historial y costo por km.
- **Documentación y vencimientos**: seguros, VTV/RTO, RUTA, cursos, etc. con tablero único de vencimientos (documentos, licencias, contratos, services, insumos) y avisos a 30/15/7 días.
- **Costos**: el combustible resta en el resultado de cada viaje y en el costo agrícola (viajes de cosecha y labores); la ficha de cada vehículo muestra combustible, mantenimiento, cubiertas, gastos y costo por km.
- Dashboard: combustible del mes, vencimientos y alertas de documentos, services y consumo anormal.
- Corrección: los formularios de combustible y mantenimiento conservan lo escrito si hay un error.

## v0.4.2 — Cambios pedidos (FB-008) e identidad Campo Fértil (2026-09-26)
- **Marca Campo Fértil**: logo en el menú, el ingreso y el ícono; colores verde campo y naranja; títulos en tipografía condensada (Barlow Condensed, equivalente libre de la DIN de la marca), incluida en la app sin depender de Internet.
- **Viajes**: toneladas en origen y en destino con su diferencia; asignación por **equipo completo** (tractor + acoplado) armado en el maestro de Equipos y modificable; **sin kilómetros**; **tarifas dentro de cada viaje** (cliente, fletero para equipos de terceros, chofer para equipos propios) con sugerencia del último viaje igual; **mercadería propia** con el campo de donde sale; el **retorno** es un viaje más vinculado al de origen. Se quitaron las solapas Tarifas y Retornos.
- **Orígenes y destinos** precargados con las principales ciudades y puertos cerealeros (incluida Villaguay).
- **Campos y lotes** en la misma pantalla: los lotes de cada campo con **varios cultivos por lote** (ej. 50 ha maíz + 50 ha soja) y lo cosechado con su rinde; altas rápidas de lote, cultivo y cosecha.
- **Campañas por producto** (ej. “Soja 2026/2027”) y creación de varias de una vez.
- **Flota en una sola pantalla** con solapas: Equipos, Tractores, Acoplados, Maquinaria y Choferes.
- **Choferes**: sin sección de contacto; modalidad **sueldo fijo + comisión** (el sueldo se suma en la liquidación y aparece en el PDF).
- **Importar** desde Excel (.xlsx) o CSV en todos los maestros: plantilla, vista previa con errores por fila y confirmación revalidada en el servidor.
- Base de datos: migración que solo agrega columnas y tablas (no borra datos). Incluye además las tablas de flota de la Etapa 5 (combustible, mantenimiento, cubiertas, documentos), todavía sin pantallas: esa etapa sigue en pausa.

## v0.4.1 — Actualizador para carpetas descargadas como ZIP (2026-09-26)
- ACTUALIZAR ERP ya no falla con “invalid refspec 'HEAD'” (FB-009): conecta o repara sola la carpeta con GitHub y, la primera vez, instala los archivos del programa de la última versión (con backup previo; nunca toca `.env`, backups, registros ni la base de datos).
- PREPARAR ERP usa la misma conexión reparable y muestra el detalle si GitHub no responde.
- Git se ejecuta solo para la carpeta del ERP (sin cambiar la configuración global), aunque la carpeta se haya creado con otro usuario o como administrador.

## v0.4.0 — Etapa 4: liquidación de choferes (2026-09-26)
- **Reglas de comisión** por chofer, cliente, producto, zona y rango de distancia, con vigencia: % sobre la facturación, $/t, $/km o $ fijo por viaje. Al asignar el chofer, el viaje guarda la regla aplicada (si no hay regla, el % de la ficha del chofer). Cambiar una regla no altera viajes ni liquidaciones anteriores.
- **Liquidaciones por período**: vista previa y creación con los viajes finalizados no liquidados, toneladas, facturación, comisión, viáticos y adelantos pendientes; adicionales y descuentos manuales; cada viaje y adelanto se liquida una sola vez.
- Estados **Borrador → Revisada → Aprobada → Pagada** (y Anulada, que libera viajes y adelantos) con historial; aprobadas y pagadas quedan congeladas.
- **PDF** de la liquidación con firmas; el chofer descarga las suyas desde su celular.
- **Adelantos** a choferes que se descuentan solos en la próxima liquidación.
- Alerta de choferes con viajes pendientes de liquidar. Datos demo con reglas, adelantos y liquidaciones.
- Corrección: consultas en secuencia dentro de las transacciones de viajes.

## v0.3.0 — Etapa 3: agricultura + permisos por usuario (2026-09-26)
- **Permisos por usuario** (FB-007): a cada usuario se le pueden agregar o quitar permisos sobre los de su rol. Matriz organizada por **módulo → ítem → acción**, con casillas para marcar un módulo o un ítem completo; se ven las diferencias con el rol.
- **Siembras** (lote · campaña · cultivo) con superficie validada contra el lote.
- **Insumos y stock** por depósito con costo promedio ponderado: ingresos, ajustes por conteo, movimientos inmutables, alertas de mínimo y vencimientos.
- **Labores** que consumen insumos del stock por dosis/ha o cantidad (el costo sale del stock, no se vuelve a cargar); anular devuelve los insumos.
- **Cosechas** múltiples por siembra (toneladas, humedad, destino, precio, ingreso) vinculables a **viajes**; viajes con **flete propio o contratado**.
- **Gastos agrícolas** directos, indirectos o generales, distribuidos por hectáreas, producción, porcentaje o importes manuales, con vista previa y reparto guardado.
- **Rendimientos y resultados**: kg/ha, t/ha, costo/ha, costo/t, ingreso/ha, margen por lote, cultivo y campo; costo productivo + logístico = costo real; cada número se puede abrir.
- **Comisiones agrícolas** por escalas de rendimiento, con copia de la regla (cambiarla no altera lo calculado), aprobación y anulación.
- Dashboard con producción, rendimiento y margen agrícola; alertas de stock bajo mínimo e insumos por vencer. Datos demo de agricultura.

## v0.2.2 — Docker Desktop instalado en otra ubicación (2026-09-26)
- Búsqueda de Docker Desktop junto al comando docker, en el registro de Windows y en el menú Inicio; arranque alternativo con `docker desktop start`.
- Si la instalación de Docker quedó incompleta, PREPARAR ERP la reinstala sola.
- ACTUALIZAR ERP descarga la nueva versión aunque Docker no esté funcionando; la instalación se completa (con backup previo) en el próximo INICIAR ERP.

## v0.2.1 — Detección e instalación de Docker (2026-09-26)
- INICIAR/PREPARAR encuentran Docker Desktop aunque la ventana no tenga el PATH actualizado.
- Si la PC no tiene `winget`, Docker Desktop y Git se descargan e instalan directamente.
- Aviso claro cuando hace falta reiniciar la PC después de instalar Docker.

## v0.2.0 — Etapa 2: viajes (2026-09-25)
- Viajes con numeración automática, asignación de camión, acoplado y chofer (sin superposición de viajes en curso).
- 9 estados con historial (fecha, hora, usuario, observación); el estado del camión y del acoplado se actualiza solo.
- Tarifas por tonelada, km o viaje, con vigencia y criterios (cliente, origen, destino, producto, zona): se aplica la más específica y el viaje guarda una copia (los históricos no cambian). Cotización en vivo al cargar el viaje.
- Kilómetros estimados, reales, cargados y vacíos; zonas configurables (local, regional, larga distancia) con km máximo y alerta de recorridos excepcionales.
- Retornos: vuelta vinculada a la ida, regreso vacío o sin retorno; circuito con km productivos, ingresos, costos y margen; alerta de camiones fuera de zona sin retorno.
- Gastos del viaje (peajes, viáticos, otros) que se anulan sin borrarse; comisión preliminar del chofer; margen con su composición.
- App del chofer para el celular: sus viajes, avanzar estados, informar toneladas/km, cargar peajes y viáticos, observaciones.
- Orígenes y destinos, productos transportados y parámetros configurables. Exportación CSV de viajes.
- Datos demo desde Configuración: 30 viajes con retornos, lugares, tarifas y usuario chofer demo.
- Correcciones: hora en formato 24 h; “Mis viajes” solo visible para choferes; alertas de equipo parado con umbral configurable.

## v0.1.1 — Entorno local con Docker (2026-09-25)
- Nueva estrategia (FB-002): el ERP corre en la PC con Docker Desktop (app + PostgreSQL 17 con volúmenes persistentes).
- Lanzadores de doble clic: `ERP.bat` (menú), INICIAR, DETENER, ACTUALIZAR (con backup previo y vuelta atrás automática), BACKUP, RESTAURAR, DIAGNOSTICAR, PREPARAR (instala Git/Docker).
- La versión visible ahora incluye etapa y entorno: `ERP v0.1.1 · Etapa 1 · Entorno local de pruebas`.
- Preparado para VPS: `docker-compose.production.yml` con HTTPS automático (Caddy), guía en `docs/despliegue.md`.
- Capa de almacenamiento de archivos (local / futuro S3). Cookie de sesión segura según el protocolo real.
- Se retiraron la configuración de Netlify y el backup de Neon.

## v0.1.0 — Etapa 1: base operativa (2026-09-25)
- Autenticación con sesiones seguras, bloqueo por intentos fallidos.
- Usuarios, roles (7 roles base + nuevos) y matriz de permisos por módulo/acción.
- Clientes, proveedores, campos (con contrato/alquiler), lotes, campañas.
- Flota: camiones, acoplados, otros equipos (modelo único extensible), estados configurables con historial y días parado.
- Choferes con licencia y datos de liquidación.
- Dashboard con indicadores y alertas (licencias, contratos, equipos parados).
- Auditoría completa con antes/después; exportación CSV; versión visible en la app.
- Datos demo marcados y borrables. CI y backups automáticos preparados.
