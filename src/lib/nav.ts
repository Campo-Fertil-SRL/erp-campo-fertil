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
      { href: "/flota", etiqueta: "Flota", permiso: ["unidades.ver", "camiones.ver", "acoplados.ver", "equipos.ver", "choferes.ver", "combustible.ver", "mantenimiento.ver", "cubiertas.ver", "documentacion.ver", "gastos_flota.ver"] },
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

/** Solapas de la pantalla única de Flota (FB-008 + Etapa 5). Las que tienen `slug` son maestros genéricos. */
export interface SolapaFlota { etiqueta: string; href: string; permiso: string; slug?: string }
export const SOLAPAS_FLOTA_TODAS: SolapaFlota[] = [
  { slug: "unidades", etiqueta: "Equipos", href: "/flota?solapa=unidades", permiso: "unidades.ver" },
  { slug: "camiones", etiqueta: "Tractores", href: "/flota?solapa=camiones", permiso: "camiones.ver" },
  { slug: "acoplados", etiqueta: "Acoplados", href: "/flota?solapa=acoplados", permiso: "acoplados.ver" },
  { slug: "equipos", etiqueta: "Maquinaria", href: "/flota?solapa=equipos", permiso: "equipos.ver" },
  { slug: "choferes", etiqueta: "Choferes", href: "/flota?solapa=choferes", permiso: "choferes.ver" },
  { etiqueta: "Combustible", href: "/flota/combustible", permiso: "combustible.ver" },
  { etiqueta: "Mantenimiento", href: "/flota/mantenimiento", permiso: "mantenimiento.ver" },
  { etiqueta: "Cubiertas", href: "/flota/cubiertas", permiso: "cubiertas.ver" },
  { slug: "documentos", etiqueta: "Documentación", href: "/flota?solapa=documentos", permiso: "documentacion.ver" },
  { etiqueta: "Vencimientos", href: "/flota/vencimientos", permiso: "documentacion.ver" },
  { slug: "gastos-flota", etiqueta: "Gastos", href: "/flota?solapa=gastos-flota", permiso: "gastos_flota.ver" },
];
/** Maestros que se muestran como solapa de Flota (sus listados redirigen ahí). */
export const SOLAPAS_FLOTA = SOLAPAS_FLOTA_TODAS.filter((s): s is SolapaFlota & { slug: string } => !!s.slug);

/** Módulos del plan que todavía no están disponibles (se muestran como referencia). */
export const PROXIMAMENTE = [
  "Compras y stock (Etapa 6)",
  "Facturación, cobranzas, pagos, caja y bancos (Etapa 7)",
];
