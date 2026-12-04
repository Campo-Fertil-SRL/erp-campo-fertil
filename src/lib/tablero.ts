// Datos del tablero ejecutivo (Etapa 9): indicadores del mes con variación contra el mes anterior y serie mensual.
import { prisma } from "./db";
import { estadoResultados } from "./costos/rentabilidad";
import { ESTADOS_ACTIVOS } from "./viajes/calculos";
import { alertasTransporte } from "./viajes/consultas";
import { pendientesVenta } from "./finanzas/ventas";
import { pendientesCompra } from "./finanzas/proveedores";
import { saldosCuentas } from "./finanzas/tesoreria";
import { resultadosCampania } from "./agro/resultados";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const hoyUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const inicioMes = (d: Date, delta = 0) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1));
const finMes = (d: Date, delta = 0) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta + 1, 0));

/** Variación porcentual (null si el anterior es 0). */
export function variacion(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((actual - anterior) / Math.abs(anterior)) * 1000) / 10;
}

/**
 * Resultado de los últimos `n` meses (el último, el mes en curso hasta hoy), con el mismo cálculo sin duplicaciones
 * de Rentabilidad. Se calcula mes a mes para que cada número coincida con lo que muestra esa pantalla.
 */
export async function serieMensual(n = 12) {
  const hoy = hoyUtc();
  const meses = Array.from({ length: n }, (_, i) => n - 1 - i).map((k) => ({ desde: inicioMes(hoy, -k), hasta: k === 0 ? hoy : finMes(hoy, -k) }));
  // Los meses se calculan a la vez (las conexiones a la base limitan cuántas consultas corren juntas): con una base
  // lejana (pruebas online) uno por uno tardaba demasiado.
  return Promise.all(meses.map(async (m) => {
    const er = await estadoResultados(m.desde, m.hasta);
    return { etiqueta: `${MESES[m.desde.getUTCMonth()]} ${String(m.desde.getUTCFullYear()).slice(2)}`, desde: m.desde, ingresos: Number(er.ingresos), costos: Number(er.costos), resultado: Number(er.resultado), transporte: Number(er.secciones[0].resultado) };
  }));
}

/** Indicadores de transporte del mes, con los del mes anterior al mismo día para comparar. */
export async function indicadoresTransporte() {
  const hoy = hoyUtc();
  const ini = inicioMes(hoy), iniAnt = inicioMes(hoy, -1);
  const mismoDiaAnt = new Date(Math.min(finMes(hoy, -1).getTime(), Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, hoy.getUTCDate())));
  const agg = (desde: Date, hasta: Date) => prisma.viaje.aggregate({ where: { fecha: { gte: desde, lte: hasta }, estado: { not: "CANCELADO" } }, _count: true, _sum: { importe: true, toneladas: true, toneladasDestino: true } });
  // Facturación por FECHA DE FACTURA (FB-038): neto (sin IVA) de facturas y notas de débito emitidas, menos notas de crédito
  const facturado = async (desde: Date, hasta: Date) => {
    const g = await prisma.comprobanteCliente.groupBy({ by: ["tipo"], where: { estado: { not: "ANULADO" }, fecha: { gte: desde, lte: hasta } }, _sum: { subtotal: true } });
    return g.reduce((a, x) => a + (x.tipo === "NOTA_CREDITO" ? -1 : 1) * Number(x._sum.subtotal ?? 0), 0);
  };
  const [mes, ant, camiones, estados, activos, retornos, lecturas, factMes, factAnt] = await Promise.all([
    agg(ini, hoy), agg(iniAnt, mismoDiaAnt),
    prisma.equipo.groupBy({ by: ["estadoId"], where: { activo: true, categoria: "CAMION" }, _count: true }),
    prisma.estadoEquipo.findMany(),
    prisma.viaje.count({ where: { estado: { in: ESTADOS_ACTIVOS } } }),
    alertasTransporte(),
    prisma.cargaCombustible.groupBy({ by: ["equipoId"], where: { activo: true, fecha: { gte: ini, lte: hoy }, odometro: { not: null }, equipo: { categoria: "CAMION" } }, _max: { odometro: true }, _min: { odometro: true } }),
    facturado(ini, hoy), facturado(iniAnt, mismoDiaAnt),
  ]);
  const cuenta = (f: (e: { nombre: string; cuentaParado: boolean }) => boolean) => camiones.filter((c) => { const e = estados.find((x) => x.id === c.estadoId); return e && f(e); }).reduce((a, c) => a + c._count, 0);
  return {
    viajes: mes._count, viajesAnt: ant._count,
    facturacion: factMes, facturacionAnt: factAnt,
    importeViajes: Number(mes._sum.importe ?? 0), // lo que suman los viajes del mes (por fecha de viaje), facturados o no
    toneladas: Number(mes._sum.toneladasDestino ?? mes._sum.toneladas ?? 0),
    enCurso: activos,
    camiones: {
      viajando: cuenta((e) => ["Asignado", "En viaje", "Cargando", "Descargando", "Regresando"].includes(e.nombre)),
      disponibles: cuenta((e) => e.nombre === "Disponible"),
      mantenimiento: cuenta((e) => e.nombre === "Mantenimiento"),
      parados: cuenta((e) => e.cuentaParado && e.nombre !== "Mantenimiento"),
      total: camiones.reduce((a, c) => a + c._count, 0),
    },
    retornosPendientes: retornos.sinRetorno.length,
    // Km recorridos en el mes según el odómetro de las cargas (aproximado: entre la primera y la última carga del mes)
    kmMes: lecturas.reduce((a, l) => a + ((l._max.odometro ?? 0) - (l._min.odometro ?? 0)), 0),
  };
}

/** Indicadores de finanzas: a cobrar/pagar, caja y bancos, cobranzas y pagos del mes (con el mes anterior). */
export async function indicadoresFinanzas(u?: { cuentas?: number[] | null }) {
  const hoy = hoyUtc();
  const ini = inicioMes(hoy), iniAnt = inicioMes(hoy, -1), finAnt = finMes(hoy, -1);
  const [cobrar, pagar, cuentas, cobMes, cobAnt, pagMes, pagAnt] = await Promise.all([
    pendientesVenta({}), pendientesCompra({}), saldosCuentas(false, u), // FB-319: solo sus cajas
    prisma.cobranza.aggregate({ where: { anulada: false, fecha: { gte: ini, lte: hoy } }, _sum: { importe: true } }),
    prisma.cobranza.aggregate({ where: { anulada: false, fecha: { gte: iniAnt, lte: finAnt } }, _sum: { importe: true } }),
    prisma.pago.aggregate({ where: { anulado: false, fecha: { gte: ini, lte: hoy } }, _sum: { importe: true } }),
    prisma.pago.aggregate({ where: { anulado: false, fecha: { gte: iniAnt, lte: finAnt } }, _sum: { importe: true } }),
  ]);
  const suma = (xs: { pendiente: { toString(): string } }[]) => xs.reduce((t, x) => t + Number(x.pendiente.toString()), 0);
  const en7 = new Date(hoy.getTime() + 7 * 86400000);
  return {
    porCobrar: suma(cobrar), vencidoCobrar: suma(cobrar.filter((p) => p.pendiente.gt(0) && p.comprobante.vencimiento && p.comprobante.vencimiento < hoy)),
    porPagar: suma(pagar), pagarSemana: suma(pagar.filter((p) => p.pendiente.gt(0) && p.comprobante.vencimiento && p.comprobante.vencimiento <= en7)),
    caja: cuentas.filter((c) => c.cuenta.tipo === "CAJA").reduce((a, c) => a + Number(c.saldo), 0),
    bancos: cuentas.filter((c) => c.cuenta.tipo !== "CAJA").reduce((a, c) => a + Number(c.saldo), 0),
    cobranzas: Number(cobMes._sum.importe ?? 0), cobranzasAnt: Number(cobAnt._sum.importe ?? 0),
    pagos: Number(pagMes._sum.importe ?? 0), pagosAnt: Number(pagAnt._sum.importe ?? 0),
  };
}

/** Indicadores agrícolas de la última campaña con cosechas (o la en curso). */
export async function indicadoresAgro() {
  const campania = await prisma.campania.findFirst({ where: { activo: true, siembras: { some: { cosechas: { some: { activo: true } } } } }, orderBy: { nombre: "desc" } })
    ?? await prisma.campania.findFirst({ where: { activo: true, estado: "EN_CURSO" }, orderBy: { nombre: "desc" } });
  if (!campania) return null;
  const filas = await resultadosCampania(campania.id);
  const s = (f: (r: (typeof filas)[number]) => { toString(): string } | null) => filas.reduce((a, r) => a + Number(f(r)?.toString() ?? 0), 0);
  const ha = s((r) => r.siembra.superficieSembrada), haBase = s((r) => r.hectareasBase), tn = s((r) => r.toneladas);
  return { campania, ha, toneladas: tn, kgHa: haBase ? Math.round((tn * 1000) / haBase) : null, costo: s((r) => r.resultado.costoTotal), ingreso: s((r) => r.resultado.ingreso), margen: s((r) => r.resultado.margen) };
}
