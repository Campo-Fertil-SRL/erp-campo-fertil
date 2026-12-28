import { execFile as execFileOpenssl } from "node:child_process";
import { prisma } from "@/lib/db";

/** Limpia los datos de negocio (conserva roles, permisos, catálogos y el admin). */
export async function limpiar() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE servicios_egreso, precios_servicio_comprador, aplicaciones_recibo_canje, canjes_cereal, pagos_sueldo_items, adelantos_sueldo, pagos_sueldo, sueldos_empleado, periodos_sueldo, porcentajes_convenio, empleados, sectores_sueldo, convenios_plus, stock_lotes, movimientos_acopio, acopios_combustible, auditoria, insumos_manuales_labor, gastos_liquidacion, liquidaciones_contrato, movimientos_hacienda, partes_hacienda, fijaciones_contrato, contratos_cereal, ajustes_rentabilidad, cierres_rentabilidad, cierres_agricolas, ingresos_flota, gastos_compartidos_equipos, gastos_compartidos_flota, asignaciones_equipo, egresos_planta_silos, egresos_planta, ingresos_planta, precios_servicio_planta, silos_planta, sesiones, vistas_preferidas, vistas, pagos_chofer_medios, pagos_chofer_items, ajustes_chofer, pagos_chofer, imputaciones_cobranzas, cobranzas_medios, imputaciones_pagos, pagos_medios, movimientos_tesoreria, cobranzas, pagos, comprobantes_clientes_items, comprobantes_clientes, comprobantes_proveedores, cuentas_tesoreria, historial_ordenes_compra, recepciones_items, recepciones, items_orden_compra, ordenes_compra, cargas_combustible, mantenimientos, eventos_cubiertas, instalaciones_cubiertas, cubiertas, documentos, gastos_flota, historial_liquidaciones, liquidacion_items, adelantos_chofer, liquidaciones, reglas_comision_chofer, comisiones_agricolas, reglas_comision_agricola, gastos_distribucion, gastos_agricolas, movimientos_stock, stock_articulos, amortizaciones_camion, costos_km_estimados, distancias, km_mensuales_equipo, gastos_agro_ciclo, tarifas_labor_ha, labores, articulos, gastos_viaje, historial_estados_viaje, viajes, cosechas, siembras, tarifas, lugares, historial_estados_equipo, unidades, equipos, choferes, clientes, proveedores, lotes, usos_ganaderos, pagos_arrendamiento, cotizaciones, campos, agronomos, campanias RESTART IDENTITY CASCADE`,
  );
  await prisma.$executeRawUnsafe(`UPDATE talonarios SET proximo = 1`);
  // FB-208: las mermas por cereal no quedan de una prueba a otra
  await prisma.$executeRawUnsafe(`DELETE FROM mermas_humedad`);
  await prisma.$executeRawUnsafe(`UPDATE productos_carga SET merma_volatil = NULL, merma_manipuleo = NULL, merma_zaranda = NULL`);
  await prisma.usuario.deleteMany({ where: { email: { not: "admin@erp.local" } } });
  await prisma.usuario.update({ where: { email: "admin@erp.local" }, data: { intentosFallidos: 0, bloqueadoHasta: null, activo: true } });
}

export async function adminId() {
  return (await prisma.usuario.findUniqueOrThrow({ where: { email: "admin@erp.local" } })).id;
}

/** Corre openssl en las pruebas (la app ya no lo usa, FB-453): `entrada` va por stdin. */
export function openssl(args: string[], entrada?: string | Buffer): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const p = execFileOpenssl("openssl", args, { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 }, (e, out, err) => (e ? mal(new Error(`openssl: ${String(err || e.message).trim()}`)) : ok(out)));
    if (entrada !== undefined) p.stdin?.end(entrada); else p.stdin?.end();
  });
}
