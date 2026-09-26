export interface ItemNav { href: string; etiqueta: string; permiso: string | string[] }
export interface GrupoNav { titulo: string; items: ItemNav[] }

export const NAVEGACION: GrupoNav[] = [
  { titulo: "", items: [{ href: "/", etiqueta: "Dashboard", permiso: "dashboard.ver" }] },
  { titulo: "Mis viajes", items: [{ href: "/chofer", etiqueta: "Mis viajes", permiso: "chofer_app.ver" }] },
  {
    titulo: "Transporte",
    items: [
      { href: "/viajes", etiqueta: "Viajes", permiso: "viajes.ver" },
      { href: "/lugares", etiqueta: "Orígenes y destinos", permiso: "lugares.ver" },
      { href: "/liquidaciones", etiqueta: "Liquidaciones", permiso: "liquidaciones.ver" },
      { href: "/adelantos", etiqueta: "Adelantos a choferes", permiso: "adelantos.ver" },
      { href: "/reglas-comision-chofer", etiqueta: "Reglas de comisión", permiso: "reglas_comision_chofer.ver" },
    ],
  },
  {
    titulo: "Agricultura",
    items: [
      { href: "/campos", etiqueta: "Campos y lotes", permiso: "campos.ver" },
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
    titulo: "Stock",
    items: [
      { href: "/stock", etiqueta: "Stock e ingresos", permiso: "stock.ver" },
      { href: "/insumos", etiqueta: "Insumos", permiso: "insumos.ver" },
      { href: "/repuestos", etiqueta: "Repuestos", permiso: "repuestos.ver" },
    ],
  },
  {
    titulo: "Flota",
    items: [
      { href: "/flota", etiqueta: "Flota", permiso: ["unidades.ver", "camiones.ver", "acoplados.ver", "equipos.ver", "combustible.ver", "mantenimiento.ver", "cubiertas.ver", "documentacion.ver", "gastos_flota.ver"] },
      { href: "/choferes", etiqueta: "Choferes", permiso: "choferes.ver" },
    ],
  },
  {
    titulo: "Comercial",
    items: [
      { href: "/clientes", etiqueta: "Clientes", permiso: "clientes.ver" },
      { href: "/proveedores", etiqueta: "Proveedores", permiso: "proveedores.ver" },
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
 * Solapas de Flota (FB-012): primera fila, los vehículos y máquinas; segunda fila, su control.
 * `solapa` es el listado que se muestra en /flota?solapa=… (maestros genéricos o el combinado de tractores y acoplados).
 */
export interface SolapaFlota { etiqueta: string; href: string; permiso: string | string[]; solapa?: string; fila: 1 | 2 }
export const SOLAPAS_FLOTA_TODAS: SolapaFlota[] = [
  { solapa: "unidades", etiqueta: "Equipos", href: "/flota?solapa=unidades", permiso: "unidades.ver", fila: 1 },
  { solapa: "vehiculos", etiqueta: "Tractores y acoplados", href: "/flota?solapa=vehiculos", permiso: ["camiones.ver", "acoplados.ver"], fila: 1 },
  { solapa: "equipos", etiqueta: "Maquinaria", href: "/flota?solapa=equipos", permiso: "equipos.ver", fila: 1 },
  { etiqueta: "Combustible", href: "/flota/combustible", permiso: "combustible.ver", fila: 2 },
  { etiqueta: "Mantenimiento", href: "/flota/mantenimiento", permiso: "mantenimiento.ver", fila: 2 },
  { etiqueta: "Cubiertas", href: "/flota/cubiertas", permiso: "cubiertas.ver", fila: 2 },
  { etiqueta: "Vencimientos", href: "/flota/vencimientos", permiso: "documentacion.ver", fila: 2 },
  { solapa: "gastos-flota", etiqueta: "Gastos", href: "/flota?solapa=gastos-flota", permiso: "gastos_flota.ver", fila: 2 },
];
/** Maestros cuyo listado se muestra dentro de Flota (su ruta propia redirige a la solapa). */
export const SOLAPA_DE_MAESTRO: Record<string, string> = { unidades: "unidades", camiones: "vehiculos", acoplados: "vehiculos", equipos: "equipos", "gastos-flota": "gastos-flota" };

/** Módulos del plan que todavía no están disponibles (se muestran como referencia). */
export const PROXIMAMENTE = [
  "Compras y stock (Etapa 6)",
  "Facturación, cobranzas, pagos, caja y bancos (Etapa 7)",
];
