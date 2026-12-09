// Catálogo de permisos: módulo × acción. El seed sincroniza la tabla
// `permisos` con este catálogo. La autorización real SIEMPRE se valida en el
// servidor contra la base (ver auth.ts), nunca por nombre de rol.

export const ACCIONES = {
  ver: "Ver",
  crear: "Crear",
  editar: "Editar",
  anular: "Eliminar/Anular",
  revisar: "Revisar",
  aprobar: "Aprobar",
  liquidar: "Liquidar",
  configurar: "Configurar",
  exportar: "Exportar",
  importar: "Importar",
} as const;
export type Accion = keyof typeof ACCIONES;

export interface ModuloPermiso {
  codigo: string;
  nombre: string;
  grupo: string;
  acciones: Accion[];
}

const ABM: Accion[] = ["ver", "crear", "editar", "anular", "exportar"];

export const MODULOS: ModuloPermiso[] = [
  { codigo: "dashboard", nombre: "Dashboard", grupo: "General", acciones: ["ver"] },
  { codigo: "calendario", nombre: "Calendario (vencimientos y eventos)", grupo: "General", acciones: ["ver", "crear", "editar", "anular"] }, // FB-295
  { codigo: "clientes", nombre: "Clientes", grupo: "Comercial", acciones: ABM },
  { codigo: "proveedores", nombre: "Proveedores", grupo: "Comercial", acciones: ABM },
  { codigo: "campos", nombre: "Campos", grupo: "Agricultura", acciones: ABM },
  { codigo: "lotes", nombre: "Lotes", grupo: "Agricultura", acciones: ABM },
  { codigo: "campanias", nombre: "Campañas", grupo: "Agricultura", acciones: ABM },
  { codigo: "siembras", nombre: "Siembras (lote · campaña · cultivo)", grupo: "Agricultura", acciones: ABM },
  { codigo: "labores", nombre: "Labores", grupo: "Agricultura", acciones: ABM },
  { codigo: "cosechas", nombre: "Cosechas", grupo: "Agricultura", acciones: ABM },
  { codigo: "gastos_agricolas", nombre: "Gastos agrícolas", grupo: "Agricultura", acciones: ABM },
  { codigo: "rendimientos", nombre: "Rendimientos y resultados", grupo: "Agricultura", acciones: ["ver", "exportar"] },
  { codigo: "resultado_agricola", nombre: "Estado de resultados agrícola (cierre de campañas)", grupo: "Agricultura", acciones: ["configurar"] }, // FB-262: cerrar y reabrir campañas
  { codigo: "comisiones_agricolas", nombre: "Comisiones agrícolas", grupo: "Agricultura", acciones: ["ver", "crear", "editar", "anular", "aprobar", "exportar"] },
  { codigo: "ganaderia", nombre: "Ganadería (lotes con ganado y su costo)", grupo: "Ganadería", acciones: ["ver", "editar", "exportar"] },
  // FB-239: «crear» = el encargado manda su parte desde el celular; «ver» = ver los partes de todos los campos
  { codigo: "partes_hacienda", nombre: "Parte diario de hacienda (encargado de campo)", grupo: "Ganadería", acciones: ["ver", "crear"] },
  // FB-292: encargado general: manda el parte de TODOS los campos (sin esto, cada encargado solo el de los campos asignados)
  { codigo: "partes_hacienda_todos", nombre: "Parte diario de hacienda de todos los campos (encargado general)", grupo: "Ganadería", acciones: ["crear"] },
  { codigo: "insumos", nombre: "Insumos (catálogo)", grupo: "Stock", acciones: ABM },
  { codigo: "repuestos", nombre: "Repuestos (catálogo)", grupo: "Stock", acciones: ABM },
  { codigo: "articulos", nombre: "Artículos (todos: insumos, repuestos, cubiertas, otros)", grupo: "Stock", acciones: ABM },
  { codigo: "depositos", nombre: "Depósitos", grupo: "Stock", acciones: ABM },
  { codigo: "stock", nombre: "Stock: ingresos directos, transferencias, ajustes, bajas y movimientos", grupo: "Stock", acciones: ["ver", "crear", "editar", "exportar"] },
  { codigo: "compras", nombre: "Órdenes de compra", grupo: "Compras", acciones: ["ver", "crear", "editar", "anular", "aprobar", "exportar"] },
  { codigo: "recepciones", nombre: "Recepción de mercadería", grupo: "Compras", acciones: ["ver", "crear"] },
  { codigo: "unidades", nombre: "Equipos (tractor + acoplado)", grupo: "Flota", acciones: ABM },
  { codigo: "camiones", nombre: "Camiones", grupo: "Flota", acciones: ABM },
  { codigo: "acoplados", nombre: "Acoplados/Semirremolques", grupo: "Flota", acciones: ABM },
  { codigo: "equipos", nombre: "Maquinaria y otros equipos", grupo: "Flota", acciones: ABM },
  { codigo: "choferes", nombre: "Choferes", grupo: "Flota", acciones: ABM },
  { codigo: "combustible", nombre: "Combustible", grupo: "Flota", acciones: ["ver", "crear", "anular", "exportar", "importar"] }, // importar: solo Administración (FB-090)
  { codigo: "mantenimiento", nombre: "Mantenimiento", grupo: "Flota", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "cubiertas", nombre: "Cubiertas", grupo: "Flota", acciones: ["ver", "crear", "editar", "anular", "exportar"] },
  { codigo: "documentacion", nombre: "Documentación y vencimientos", grupo: "Flota", acciones: ABM },
  { codigo: "gastos_flota", nombre: "Gastos de flota", grupo: "Flota", acciones: ABM },
  { codigo: "km_equipos", nombre: "Km por camión y mes (carga e importación, solo Administración)", grupo: "Flota", acciones: ["ver", "editar"] },
  { codigo: "planta", nombre: "Planta de acopio (ingresos, silos, servicios)", grupo: "Planta", acciones: [...ABM, "configurar", "importar"] }, // FB-160
  { codigo: "viajes", nombre: "Viajes", grupo: "Transporte", acciones: [...ABM, "aprobar"] },
  { codigo: "lugares", nombre: "Orígenes y destinos", grupo: "Transporte", acciones: ABM },
  { codigo: "chofer_app", nombre: "App del chofer (sus viajes)", grupo: "Transporte", acciones: ["ver", "editar"] },
  { codigo: "cuenta_corriente_choferes", nombre: "Cuenta corriente de choferes (ajustes)", grupo: "Choferes", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "pagos_choferes", nombre: "Órdenes de pago a choferes", grupo: "Choferes", acciones: ["ver", "crear", "anular"] },
  { codigo: "liquidaciones", nombre: "Liquidaciones de choferes", grupo: "Transporte", acciones: ["ver", "crear", "editar", "anular", "revisar", "aprobar", "liquidar", "exportar"] },
  { codigo: "adelantos", nombre: "Adelantos a choferes", grupo: "Transporte", acciones: ["ver", "crear", "anular"] },
  { codigo: "reglas_comision_chofer", nombre: "Reglas de comisión de choferes", grupo: "Transporte", acciones: ABM },
  { codigo: "facturacion", nombre: "Facturación a clientes", grupo: "Finanzas", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "cobranzas", nombre: "Cobranzas", grupo: "Finanzas", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "comprobantes_proveedores", nombre: "Facturas de proveedores", grupo: "Finanzas", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "pagos", nombre: "Pagos a proveedores", grupo: "Finanzas", acciones: ["ver", "crear", "anular", "exportar"] },
  { codigo: "cuentas_corrientes", nombre: "Cuentas corrientes (clientes y proveedores)", grupo: "Finanzas", acciones: ["ver", "exportar"] },
  { codigo: "tesoreria", nombre: "Caja y bancos", grupo: "Finanzas", acciones: [...ABM, "configurar"] }, // configurar (FB-283): asociar adelantos ya cargados a una caja; solo Administrador
  { codigo: "reportes", nombre: "Reportes (cada reporte exige además el permiso de su módulo)", grupo: "Costos", acciones: ["ver", "exportar"] },
  { codigo: "rentabilidad", nombre: "Rentabilidad y estado de resultados", grupo: "Costos", acciones: ["ver", "exportar"] },
  { codigo: "rentabilidad_flota", nombre: "Rentabilidad de flota (resultado por equipo, por viaje, cierres y ajustes)", grupo: "Costos", acciones: [...ABM, "configurar"] }, // FB-161
  { codigo: "sueldos", nombre: "Sueldos (empleados, resúmenes del contador, Plus, pagos y adelantos)", grupo: "Administración", acciones: ["ver", "crear", "editar", "anular", "importar", "liquidar", "exportar"] }, // FB-350 (liquidar = pagar)
  { codigo: "usuarios", nombre: "Usuarios", grupo: "Administración", acciones: ["ver", "crear", "editar", "anular"] },
  { codigo: "roles", nombre: "Roles y permisos", grupo: "Administración", acciones: ["ver", "crear", "editar", "configurar"] },
  { codigo: "auditoria", nombre: "Auditoría", grupo: "Administración", acciones: ["ver", "exportar"] },
  { codigo: "configuracion", nombre: "Configuración", grupo: "Administración", acciones: ["ver", "configurar"] },
];

/**
 * Módulos deshabilitados para TODOS los usuarios, incluido el administrador (FB-082): sus permisos no se otorgan aunque
 * el rol o el usuario los tengan guardados (quedan guardados: al volver a habilitar el módulo, vuelven como estaban).
 * Finanzas (facturación, cobranzas, facturas y pagos de proveedores, cuentas corrientes, caja y bancos) no se lleva
 * en el ERP por ahora. FB-282: «Caja y bancos» (tesorería) se vuelve a habilitar para llevar la caja de la oficina.
 */
export const MODULOS_DESHABILITADOS = ["facturacion", "cobranzas", "comprobantes_proveedores", "pagos", "cuentas_corrientes"];
export const permisoHabilitado = (codigo: string) => !MODULOS_DESHABILITADOS.includes(codigo.split(".")[0]);

/** Orden de los módulos (grupos del menú). Cada módulo contiene ítems (pantallas) con sus acciones. */
export const ORDEN_MODULOS = ["General", "Agricultura", "Ganadería", "Planta", "Transporte", "Flota", "Stock", "Compras", "Finanzas", "Costos", "Comercial", "Administración"];

export function modulosConItems() {
  const grupos = [...new Set(MODULOS.map((m) => m.grupo))].sort((a, b) => {
    const ia = ORDEN_MODULOS.indexOf(a), ib = ORDEN_MODULOS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return grupos.map((g) => ({ nombre: g, items: MODULOS.filter((m) => m.grupo === g).map((m) => ({ codigo: m.codigo, nombre: permisoHabilitado(m.codigo) ? m.nombre : `${m.nombre} (módulo deshabilitado para todos)`, acciones: m.acciones as string[] })) }));
}

export function todosLosPermisos(): string[] {
  return MODULOS.flatMap((m) => m.acciones.map((a) => `${m.codigo}.${a}`));
}

export const ROLES_BASE: { codigo: string; nombre: string; descripcion: string }[] = [
  { codigo: "ADMINISTRADOR", nombre: "Administrador", descripcion: "Acceso total al sistema" },
  { codigo: "ADMINISTRACION", nombre: "Administración", descripcion: "Gestión administrativa, comercial y financiera" },
  { codigo: "CAMPO", nombre: "Campo", descripcion: "Producción agrícola: campos, lotes, campañas y labores" },
  { codigo: "LOGISTICA", nombre: "Logística", descripcion: "Viajes, flota y choferes" },
  { codigo: "MANTENIMIENTO", nombre: "Mantenimiento", descripcion: "Equipos, mantenimiento, cubiertas y repuestos" },
  { codigo: "CHOFER", nombre: "Chofer", descripcion: "Interfaz simplificada: solo sus viajes" },
  { codigo: "ENCARGADO_CAMPO", nombre: "Encargado de campo", descripcion: "Interfaz simplificada: solo manda el parte diario de hacienda de su campo" },
  { codigo: "CONSULTA", nombre: "Consulta", descripcion: "Solo lectura y exportación" },
];

const conAcciones = (modulos: string[], acciones: Accion[]) =>
  modulos.flatMap((m) => {
    const mod = MODULOS.find((x) => x.codigo === m);
    return mod ? mod.acciones.filter((a) => acciones.includes(a)).map((a) => `${m}.${a}`) : [];
  });

/** Permisos iniciales por rol. Solo se aplican al crear el rol (el seed no pisa cambios hechos desde la app). */
export function permisosInicialesDeRol(codigo: string): string[] {
  const todos = todosLosPermisos();
  switch (codigo) {
    case "ADMINISTRADOR":
      return todos;
    case "ADMINISTRACION":
      return todos.filter((p) => (!p.startsWith("roles.") || p === "roles.ver") && !p.startsWith("chofer_app.") && p !== "partes_hacienda.crear" && p !== "partes_hacienda_todos.crear" && p !== "tesoreria.configurar");
    case "CAMPO":
      return [
        "dashboard.ver",
        "calendario.ver", "calendario.crear", "calendario.editar", // FB-295
        ...conAcciones(["campos", "lotes", "campanias", "siembras", "labores", "cosechas", "gastos_agricolas", "insumos"], ["ver", "crear", "editar", "exportar"]),
        ...conAcciones(["rendimientos", "stock", "comisiones_agricolas"], ["ver", "crear", "exportar"]),
        ...conAcciones(["compras", "recepciones"], ["ver", "crear"]),
        ...conAcciones(["clientes", "proveedores", "equipos", "articulos", "depositos"], ["ver"]),
        "reportes.ver", "reportes.exportar",
      ];
    case "LOGISTICA":
      return [
        "dashboard.ver",
        "calendario.ver", "calendario.crear", "calendario.editar", // FB-295
        ...conAcciones(["unidades", "camiones", "acoplados", "equipos", "choferes", "viajes", "lugares", "documentacion", "gastos_flota"], ["ver", "crear", "editar", "exportar"]),
        ...conAcciones(["combustible"], ["ver", "crear", "exportar"]),
        ...conAcciones(["mantenimiento", "cubiertas"], ["ver"]),
        "viajes.anular",
        ...conAcciones(["liquidaciones", "adelantos", "reglas_comision_chofer"], ["ver", "crear", "editar"]),
        "liquidaciones.revisar", // revisa; la aprobación queda para quien tenga liquidaciones.aprobar (FB-040)
        ...conAcciones(["cuenta_corriente_choferes", "pagos_choferes"], ["ver"]),
        "rentabilidad.ver", "rentabilidad_flota.ver", "reportes.ver", "reportes.exportar",
        ...conAcciones(["clientes", "proveedores", "campos", "lotes", "campanias"], ["ver"]),
      ];
    case "MANTENIMIENTO":
      return [
        "dashboard.ver",
        "calendario.ver", "calendario.crear", "calendario.editar", // FB-295
        ...conAcciones(["unidades", "camiones", "acoplados", "equipos"], ["ver", "editar"]),
        ...conAcciones(["mantenimiento", "cubiertas", "repuestos", "combustible", "documentacion", "gastos_flota"], ["ver", "crear", "editar", "anular", "exportar"]),
        "stock.crear", "stock.editar",
        ...conAcciones(["compras", "recepciones"], ["ver", "crear"]),
        ...conAcciones(["proveedores", "choferes", "insumos", "stock", "articulos", "depositos"], ["ver"]),
        "reportes.ver", "reportes.exportar",
      ];
    case "CHOFER":
      return ["chofer_app.ver", "chofer_app.editar"];
    case "ENCARGADO_CAMPO":
      return ["partes_hacienda.crear"];
    case "CONSULTA":
      return todos.filter((p) => (p.endsWith(".ver") || p.endsWith(".exportar")) && !p.startsWith("usuarios.") && !p.startsWith("roles.") && !p.startsWith("chofer_app.") && !p.startsWith("sueldos.")); // FB-350: sueldos, datos sensibles
    default:
      return [];
  }
}
