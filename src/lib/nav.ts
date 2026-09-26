export interface ItemNav { href: string; etiqueta: string; permiso: string }
export interface GrupoNav { titulo: string; items: ItemNav[] }

export const NAVEGACION: GrupoNav[] = [
  { titulo: "", items: [{ href: "/", etiqueta: "Dashboard", permiso: "dashboard.ver" }] },
  { titulo: "Mis viajes", items: [{ href: "/chofer", etiqueta: "Mis viajes", permiso: "chofer_app.ver" }] },
  {
    titulo: "Transporte",
    items: [
      { href: "/viajes", etiqueta: "Viajes", permiso: "viajes.ver" },
      { href: "/viajes/retornos", etiqueta: "Retornos", permiso: "viajes.ver" },
      { href: "/tarifas", etiqueta: "Tarifas", permiso: "tarifas.ver" },
      { href: "/lugares", etiqueta: "Orígenes y destinos", permiso: "lugares.ver" },
      { href: "/liquidaciones", etiqueta: "Liquidaciones", permiso: "liquidaciones.ver" },
      { href: "/adelantos", etiqueta: "Adelantos a choferes", permiso: "adelantos.ver" },
      { href: "/reglas-comision-chofer", etiqueta: "Reglas de comisión", permiso: "reglas_comision_chofer.ver" },
    ],
  },
  {
    titulo: "Agricultura",
    items: [
      { href: "/campos", etiqueta: "Campos", permiso: "campos.ver" },
      { href: "/lotes", etiqueta: "Lotes", permiso: "lotes.ver" },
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
    ],
  },
  {
    titulo: "Flota",
    items: [
      { href: "/camiones", etiqueta: "Camiones", permiso: "camiones.ver" },
      { href: "/acoplados", etiqueta: "Acoplados", permiso: "acoplados.ver" },
      { href: "/equipos", etiqueta: "Otros equipos", permiso: "equipos.ver" },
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

/** Módulos del plan que todavía no están disponibles (se muestran como referencia). */
export const PROXIMAMENTE = [
  "Combustible, mantenimiento, cubiertas y vencimientos (Etapa 5)",
  "Compras y stock (Etapa 6)",
  "Facturación, cobranzas, pagos, caja y bancos (Etapa 7)",
];
