/** tambien: otras pantallas que marcan este ítem como activo (ej. liquidaciones dentro de la cuenta corriente). */
export interface ItemNav { href: string; etiqueta: string; permiso: string | string[]; tambien?: string[] }
export interface GrupoNav { titulo: string; items: ItemNav[] }

export const NAVEGACION: GrupoNav[] = [
  { titulo: "", items: [{ href: "/", etiqueta: "Dashboard", permiso: "dashboard.ver" }, { href: "/alertas", etiqueta: "Alertas", permiso: "dashboard.ver" }, { href: "/calendario", etiqueta: "Calendario", permiso: "calendario.ver" }, { href: "/reportes", etiqueta: "Reportes", permiso: "reportes.ver" }] },
  // FB-467: pestaña propia, arriba: emitir cartas de porte y confirmar las que nos emiten
  {
    titulo: "Cartas de porte",
    items: [
      { href: "/cartas-porte", etiqueta: "Emitir y emitidas", permiso: "planta.ver" },
      { href: "/cartas-porte/recibidas", etiqueta: "Confirmar recibidas", permiso: "planta.ver" },
    ],
  },
  // FB-469: certificación electrónica de granos (ARCA)
  {
    titulo: "Certificados de granos",
    items: [
      { href: "/certificados-granos", etiqueta: "Emitidos", permiso: "planta.ver" },
      { href: "/certificados-granos/deposito", etiqueta: "Depósito", permiso: "planta.editar" },
      { href: "/certificados-granos/retiro", etiqueta: "Retiro / transferencia", permiso: "planta.editar" },
      { href: "/certificados-granos/preexistente", etiqueta: "Preexistente (papel)", permiso: "planta.editar" },
    ],
  },
  { titulo: "Mis viajes", items: [{ href: "/chofer", etiqueta: "Mis viajes", permiso: "chofer_app.ver" }] },
  { titulo: "Mi campo", items: [{ href: "/parte", etiqueta: "Parte de hacienda", permiso: "partes_hacienda.crear" }] },
  // FB-254: Costos arriba de todo (después del Dashboard)
  {
    titulo: "Costos",
    items: [
      { href: "/rentabilidad", etiqueta: "Rentabilidad", permiso: "rentabilidad.ver" },
      { href: "/rentabilidad-flota", etiqueta: "Rentabilidad de flota", permiso: "rentabilidad_flota.ver" }, // FB-161
      // FB-394: «Resultados agrícolas» (/rendimientos) salió del menú: repetía el Estado de resultados agrícola
      { href: "/resultado-agricola", etiqueta: "Estado de resultados agrícola", permiso: "campos.ver" },
    ],
  },
  {
    titulo: "Transporte",
    items: [
      { href: "/transporte", etiqueta: "Tablero de transporte", permiso: "viajes.ver" },
      { href: "/viajes", etiqueta: "Viajes", permiso: "viajes.ver" },
      { href: "/viajes/turnos", etiqueta: "Turnos / cupos", permiso: "viajes.ver" }, // FB-304
      { href: "/fleteros", etiqueta: "Fleteros", permiso: "proveedores.ver" },
      { href: "/lugares", etiqueta: "Orígenes y destinos", permiso: "lugares.ver" },
      { href: "/distancias", etiqueta: "Distancias", permiso: "lugares.ver" },
    ],
  },
  {
    titulo: "Planta",
    items: [
      { href: "/planta", etiqueta: "Ingresos", permiso: "planta.ver" },
      { href: "/planta/egresos", etiqueta: "Egresos", permiso: "planta.ver" },
      { href: "/planta/contratos", etiqueta: "Contratos de venta", permiso: "planta.ver" },
      { href: "/planta/liquidaciones", etiqueta: "Liquidaciones del comprador", permiso: "planta.ver" }, // FB-265
      { href: "/planta/stock", etiqueta: "Stock de cereal", permiso: "planta.ver" },
      { href: "/planta/servicios", etiqueta: "Servicios a productores", permiso: "planta.ver" },
      { href: "/planta/servicios-comprador", etiqueta: "Servicios de los compradores", permiso: "planta.ver" }, // FB-430
      { href: "/silos-planta", etiqueta: "Silos", permiso: "planta.ver" },
      { href: "/planta/precios", etiqueta: "Precios de servicios", permiso: "planta.ver" },
      { href: "/planta/mermas", etiqueta: "Mermas por cereal", permiso: "planta.ver" },
    ],
  },
  {
    titulo: "Choferes",
    items: [
      { href: "/choferes", etiqueta: "Choferes", permiso: "choferes.ver" },
      // Liquidaciones, adelantos y órdenes de pago se manejan desde la cuenta corriente (FB-051)
      { href: "/cuenta-corriente-choferes", etiqueta: "Cuenta corriente", permiso: "cuenta_corriente_choferes.ver", tambien: ["/liquidaciones", "/adelantos", "/pagos-choferes", "/ajustes-choferes"] },
    ],
  },
  {
    titulo: "Agricultura",
    items: [
      { href: "/tablero-siembra", etiqueta: "Tablero de siembra", permiso: "siembras.ver" },
      { href: "/campos", etiqueta: "Campos y lotes", permiso: "campos.ver" },
      { href: "/costos-campos", etiqueta: "Costos por campaña", permiso: "campos.ver" },
      { href: "/agronomos", etiqueta: "Ingenieros agrónomos", permiso: "campos.ver" },
      { href: "/campanias", etiqueta: "Campañas", permiso: "campanias.ver" },
      { href: "/siembras", etiqueta: "Siembras", permiso: "siembras.ver" },
      { href: "/labores", etiqueta: "Labores", permiso: "labores.ver" },
      { href: "/cosechas", etiqueta: "Cosechas", permiso: "cosechas.ver" },
      { href: "/gastos-agricolas", etiqueta: "Gastos agrícolas", permiso: "gastos_agricolas.ver" },
      { href: "/rendimientos", etiqueta: "Rendimientos", permiso: "rendimientos.ver" },
      { href: "/comisiones-agricolas", etiqueta: "Comisiones agrícolas", permiso: "comisiones_agricolas.ver" },
    ],
  },
  {
    // La llevan personas distintas que la agricultura (FB-078): menú y permiso propios
    titulo: "Ganadería",
    items: [
      { href: "/ganaderia", etiqueta: "Lotes con ganadería", permiso: "ganaderia.ver" },
      { href: "/ganaderia/partes", etiqueta: "Partes diarios de hacienda", permiso: "partes_hacienda.ver" },
      { href: "/ganaderia/stock", etiqueta: "Stock de hacienda", permiso: "partes_hacienda.ver" },
    ],
  },
  {
    titulo: "Compras y stock",
    items: [
      { href: "/compras", etiqueta: "Órdenes de compra", permiso: "compras.ver" },
      { href: "/proveedores", etiqueta: "Proveedores", permiso: "proveedores.ver" },
      { href: "/stock", etiqueta: "Stock y movimientos", permiso: "stock.ver" },
      // FB-332: «Artículos» se sacó del menú (mostraba lo mismo que Insumos agrícolas); la pantalla sigue en /articulos
      { href: "/insumos", etiqueta: "Insumos agrícolas", permiso: "insumos.ver" },
      { href: "/repuestos", etiqueta: "Repuestos", permiso: "repuestos.ver" },
      { href: "/depositos", etiqueta: "Depósitos", permiso: "depositos.ver" },
    ],
  },
  {
    titulo: "Flota",
    items: [
      { href: "/flota", etiqueta: "Flota", permiso: ["unidades.ver", "camiones.ver", "acoplados.ver", "equipos.ver"] },
      { href: "/flota/combustible", etiqueta: "Combustible", permiso: "combustible.ver" },
      { href: "/flota/acopios", etiqueta: "Acopio de combustible", permiso: "combustible.ver" },
      { href: "/flota/canjes", etiqueta: "Canje de cereal", permiso: "combustible.ver" },
      { href: "/flota/mantenimiento", etiqueta: "Mantenimiento", permiso: "mantenimiento.ver" },
      { href: "/flota/cubiertas", etiqueta: "Cubiertas", permiso: "cubiertas.ver" },
      { href: "/flota/vencimientos", etiqueta: "Vencimientos", permiso: "documentacion.ver" },
      { href: "/gastos-flota", etiqueta: "Gastos de flota", permiso: "gastos_flota.ver" },
      { href: "/km-equipos", etiqueta: "Km por mes", permiso: "km_equipos.ver" },
      { href: "/importar/flota", etiqueta: "Importar km y combustible", permiso: ["km_equipos.editar", "combustible.importar"] },
    ],
  },
  {
    titulo: "Finanzas",
    items: [
      { href: "/facturas", etiqueta: "Facturación", permiso: "facturacion.ver" },
      { href: "/cobranzas", etiqueta: "Cobranzas", permiso: "cobranzas.ver" },
      { href: "/facturas-proveedores", etiqueta: "Facturas de proveedores", permiso: "comprobantes_proveedores.ver" },
      { href: "/pagos", etiqueta: "Pagos", permiso: "pagos.ver" },
      { href: "/cuentas-corrientes", etiqueta: "Cuentas corrientes", permiso: "cuentas_corrientes.ver" },
      { href: "/tesoreria", etiqueta: "Caja y bancos", permiso: "tesoreria.ver" },
      { href: "/sueldos", etiqueta: "Sueldos", permiso: "sueldos.ver" }, // FB-350
    ],
  },
  {
    titulo: "Comercial",
    items: [
      { href: "/clientes", etiqueta: "Clientes", permiso: "clientes.ver" },
    ],
  },
  {
    titulo: "Administración",
    items: [
      { href: "/usuarios", etiqueta: "Usuarios", permiso: "usuarios.ver" },
      { href: "/roles", etiqueta: "Roles y permisos", permiso: "roles.ver" },
      { href: "/auditoria", etiqueta: "Auditoría", permiso: "auditoria.ver" },
      { href: "/configuracion", etiqueta: "Configuración", permiso: "configuracion.ver" },
    ],
  },
];

/**
 * Solapas de Flota (FB-012/FB-014): equipos, tractores y acoplados, maquinaria. Combustible, mantenimiento,
 * cubiertas, vencimientos y gastos son ítems propios del menú.
 * `solapa` es el listado que se muestra en /flota?solapa=… (maestros genéricos o el combinado de tractores y acoplados).
 */
export interface SolapaFlota { etiqueta: string; href: string; permiso: string | string[]; solapa?: string; fila: 1 }
export const SOLAPAS_FLOTA_TODAS: SolapaFlota[] = [
  { solapa: "unidades", etiqueta: "Equipos", href: "/flota?solapa=unidades", permiso: "unidades.ver", fila: 1 },
  { solapa: "vehiculos", etiqueta: "Tractores y acoplados", href: "/flota?solapa=vehiculos", permiso: ["camiones.ver", "acoplados.ver"], fila: 1 },
  { solapa: "equipos", etiqueta: "Maquinaria", href: "/flota?solapa=equipos", permiso: "equipos.ver", fila: 1 },
  { solapa: "movilidades", etiqueta: "Movilidades", href: "/flota?solapa=movilidades", permiso: "equipos.ver", fila: 1 }, // FB-321
];
/** Maestros cuyo listado se muestra dentro de Flota (su ruta propia redirige a la solapa). */
export const SOLAPA_DE_MAESTRO: Record<string, string> = { unidades: "unidades", camiones: "vehiculos", acoplados: "vehiculos", equipos: "equipos", movilidades: "movilidades" };
