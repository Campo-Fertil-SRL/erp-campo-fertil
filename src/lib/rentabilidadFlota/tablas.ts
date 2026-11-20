// Rentabilidad de flota (FB-161): las tablas de cada vista, una sola definición para la pantalla, el Excel y el PDF.
import { Decimal } from "decimal.js";
import type { Celda, Columna, ResultadoReporte } from "../reportes/catalogo";
import { LINEAS_RF, MOTIVOS_PARADA, SECCIONES, type Seccion } from "./calculos";
import { estadoPorNivel, evolucionMensual, filtraPorViaje, rentabilidadPorViaje } from "./agregados";
import { etiquetaMes, NOMBRE_RETORNO, type Consulta, type datosConsulta } from "./consulta";

type Datos = Awaited<ReturnType<typeof datosConsulta>>;
const n = (v: Decimal | null | undefined): number | null => (v === null || v === undefined ? null : Number(v.toFixed(2)));

/** Estado de resultados mes a mes de una fila (equipo/conjunto) o de toda la flota. */
export function tablaEstado(c: Consulta, d: Datos): ResultadoReporte & { generales: boolean } {
  const clave = c.nivel === "flota" ? null : c.fila;
  const ev = evolucionMensual(d.meses, c.nivel, clave, d.cat, c.f);
  const tot = estadoPorNivel(d.meses, clave ? c.nivel : "flota", d.cat, c.f);
  const filaTot = clave ? tot.filas.find((x) => x.clave === clave) : tot.filas[0];
  const cols = [...ev.map((m) => ({ lineas: m.lineas, resumen: m.resumen, ind: m.ind, indicadores: m.indicadores, generales: m.generales })),
    { lineas: filaTot?.lineas ?? ev[0]?.lineas, resumen: filaTot?.resumen ?? ev[0]?.resumen, ind: filaTot?.ind ?? ev[0]?.ind, indicadores: filaTot?.indicadores ?? ev[0]?.indicadores, generales: tot.totalGenerales }];
  const columnas: Columna[] = [{ titulo: "Concepto" }, ...ev.map((m) => ({ titulo: `${etiquetaMes(m.mes)}${m.cerrado ? " (cerrado)" : ""}`, tipo: "pesos" as const })), { titulo: "Total", tipo: "pesos" }];
  const filas: Celda[][] = [];
  const subtotal = { A: "ingresos", B: "variables", C: "fijos", D: "depreciacion" } as const;
  for (const sec of ["A", "B", "C", "D"] as Seccion[]) {
    filas.push([`${sec}. ${SECCIONES[sec]}`, ...cols.map(() => null)]);
    for (const [k, s, nombre] of LINEAS_RF) if (s === sec && cols.some((x) => x.lineas && !x.lineas[k].isZero())) filas.push([`    ${nombre}`, ...cols.map((x) => n(x.lineas?.[k]))]);
    filas.push([`Total ${SECCIONES[sec].toLowerCase()}`, ...cols.map((x) => n(x.resumen?.[subtotal[sec as keyof typeof subtotal]]))]);
  }
  filas.push(["RESULTADO OPERATIVO (EBIT) = A − B − C − D", ...cols.map((x) => n(x.resumen?.ebit))]);
  filas.push(["Rentabilidad (EBIT / ingresos) %", ...cols.map((x) => (x.resumen?.rentabilidad ? Number(x.resumen.rentabilidad) : null))]);
  const generales = !clave && !filtraPorViaje(c.f);
  if (generales) {
    filas.push([SECCIONES.G, ...cols.map((x) => n(x.generales))]);
    filas.push(["Resultado de la flota después de generales", ...cols.map((x) => n(x.resumen?.ebit.sub(x.generales)))]);
  }
  filas.push(["INDICADORES", ...cols.map(() => null)]);
  const ind = (t: string, f: (x: (typeof cols)[number]) => number | null) => filas.push([t, ...cols.map((x) => (x.ind ? f(x) : null))]);
  ind("Km recorridos", (x) => x.ind.km || null);
  ind("Ingreso por km", (x) => n(x.indicadores.ingresoKm));
  ind("Costo por km", (x) => n(x.indicadores.costoKm));
  ind("Resultado por km", (x) => n(x.indicadores.resultadoKm));
  ind("% km cargados", (x) => x.indicadores.pctCargados);
  ind("% km vacíos", (x) => x.indicadores.pctVacios);
  ind("Litros cada 100 km", (x) => x.indicadores.litros100);
  ind("Costo de mantenimiento y cubiertas por km", (x) => n(x.indicadores.mantenimientoKm));
  ind("Viajes", (x) => x.ind.viajes);
  ind("Viajes sin retorno (vacío o sin retorno)", (x) => x.ind.viajesSinRetorno);
  ind("Retornos cargados / parciales / vacíos", () => null);
  filas[filas.length - 1] = ["Retornos cargados / parciales / vacíos", ...cols.map((x) => (x.ind ? `${x.ind.retornosCargados} / ${x.ind.retornosParciales} / ${x.ind.retornosVacios}` : null))];
  if (!filtraPorViaje(c.f) && c.nivel !== "conjunto") {
    ind("Días disponibles", (x) => x.indicadores.diasDisponibles || null);
    ind("Días trabajando (con viaje)", (x) => x.indicadores.diasTrabajando);
    ind("Días parados", (x) => x.indicadores.diasParados || null);
    for (const [m, t] of MOTIVOS_PARADA) if (m !== "FALTA_ASIGNACION") ind(`    Parado: ${t.toLowerCase()}`, (x) => x.ind.parado[m] || null);
    ind("Disponible sin viaje (falta de asignación)", (x) => x.indicadores.diasSinAsignacion || null);
  }
  // Las filas de porcentajes, km, días y viajes no son pesos: van como texto para que no se formateen como $
  const pesos = new Set(["Ingreso por km", "Costo por km", "Resultado por km", "Costo de mantenimiento y cubiertas por km"]);
  const inicioInd = filas.findIndex((f) => f[0] === "INDICADORES");
  for (let i = 0; i < filas.length; i++) {
    const t = String(filas[i][0]);
    if ((i > inicioInd && !pesos.has(t)) || t.startsWith("Rentabilidad")) filas[i] = filas[i].map((v, j) => (j === 0 || v === null ? v : typeof v === "number" ? v.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + (t.includes("%") ? " %" : "") : v));
  }
  const notas = [
    "EBIT = ingresos − costos variables − costos fijos − depreciación. Sin resultados financieros.",
    "Ingresos devengados: viajes finalizados (o ya facturados/liquidados) por su fecha; los viajes de clientes internos (Campo Fértil, etc.) y los movimientos internos van en «Movimiento interno», a su tarifa.",
    ...(filtraPorViaje(c.f) ? ["Con filtro de chofer, cliente, tipo de viaje o zona se muestran solo los importes de esos viajes (los costos fijos y la depreciación no son de un viaje)."] : []),
    ...(c.nivel === "conjunto" ? ["Conjunto: los importes de cada viaje van al conjunto con que se hizo; los del equipo que no son de un viaje se reparten entre sus conjuntos del mes según los días de asociación."] : []),
  ];
  return { columnas, filas, notas, generales };
}

/** Una fila por equipo (o conjunto) del nivel elegido, de mayor a menor resultado. */
export function tablaComparativo(c: Consulta, d: Datos): ResultadoReporte & { claves: string[] } {
  const nivel = c.nivel === "flota" ? "camion" : c.nivel;
  const e = estadoPorNivel(d.meses, nivel, d.cat, c.f);
  const columnas: Columna[] = [
    { titulo: nivel === "conjunto" ? "Conjunto" : nivel === "acoplado" ? "Acoplado" : "Tractor" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Variables", tipo: "pesos" }, { titulo: "Fijos", tipo: "pesos" }, { titulo: "Depreciación", tipo: "pesos" },
    { titulo: "EBIT", tipo: "pesos" }, { titulo: "Rentab. %", tipo: "numero" }, { titulo: "Km", tipo: "numero" }, { titulo: "Ingreso/km", tipo: "pesos" }, { titulo: "Costo/km", tipo: "pesos" }, { titulo: "Result./km", tipo: "pesos" },
    { titulo: "% km carg.", tipo: "numero" }, { titulo: "L/100 km", tipo: "numero" }, { titulo: "Viajes", tipo: "numero" }, { titulo: "Sin retorno", tipo: "numero" }, { titulo: "Días trab.", tipo: "numero" }, { titulo: "Días parados", tipo: "numero" },
  ];
  const fila = (nombre: string, x: (typeof e.filas)[number]): Celda[] => [
    nombre, n(x.resumen.ingresos), n(x.resumen.variables), n(x.resumen.fijos), n(x.resumen.depreciacion), n(x.resumen.ebit), x.resumen.rentabilidad ? Number(x.resumen.rentabilidad) : null,
    x.ind.km || null, n(x.indicadores.ingresoKm), n(x.indicadores.costoKm), n(x.indicadores.resultadoKm), x.indicadores.pctCargados, x.indicadores.litros100, x.ind.viajes, x.ind.viajesSinRetorno, x.ind.diasTrabajando, x.indicadores.diasParados || null,
  ];
  const filas = e.filas.map((x) => fila(d.nombreFila(x.clave), x));
  const t = e.total.resumen;
  const totales: Celda[] = ["Total", n(t.ingresos), n(t.variables), n(t.fijos), n(t.depreciacion), n(t.ebit), t.rentabilidad ? Number(t.rentabilidad) : null, null, null, null, null, null, null, e.filas.reduce((a, x) => a + x.ind.viajes, 0), null, null, null];
  const notas = filtraPorViaje(c.f) ? [] : [`Gastos generales de flota (no repartidos): ${e.totalGenerales.toFixed(2)}. Resultado de la flota después de generales: ${e.resultadoDespuesDeGenerales.toFixed(2)}.`];
  return { columnas, filas, totales, notas, claves: e.filas.map((x) => x.clave) };
}

export function tablaViajes(c: Consulta, d: Datos): ResultadoReporte & { alertas: number } {
  const fs = rentabilidadPorViaje(d.meses, c.f);
  const columnas: Columna[] = [
    { titulo: "Fecha", tipo: "fecha" }, { titulo: "Viaje" }, { titulo: "Tractor" }, { titulo: "Acoplado" }, { titulo: "Chofer" }, { titulo: "Cliente" }, { titulo: "Origen → destino" }, { titulo: "Retorno" },
    { titulo: "Km ida", tipo: "numero" }, { titulo: "Km retorno", tipo: "numero" }, { titulo: "Km totales", tipo: "numero" }, { titulo: "Km cargados", tipo: "numero" }, { titulo: "Km vacíos", tipo: "numero" },
    { titulo: "Ingreso ida", tipo: "pesos" }, { titulo: "Ingreso retorno", tipo: "pesos" }, { titulo: "Combustible", tipo: "pesos" }, { titulo: "Peajes", tipo: "pesos" }, { titulo: "Viáticos", tipo: "pesos" }, { titulo: "Otros directos (comisión y otros)", tipo: "pesos" },
    { titulo: "Resultado", tipo: "pesos" }, { titulo: "Ingreso/km", tipo: "pesos" }, { titulo: "Costo/km", tipo: "pesos" }, { titulo: "Result./km", tipo: "pesos" }, { titulo: "Observación" },
  ];
  const filas: Celda[][] = fs.map((x) => [
    new Date(`${x.viaje.fecha}T00:00:00Z`), `V-${String(x.viaje.numero).padStart(5, "0")}${x.retornoViaje ? ` + V-${String(x.retornoViaje.numero).padStart(5, "0")}` : ""}`,
    d.nombreEq.get(x.viaje.camionId) ?? "", x.viaje.acopladoId ? d.nombreEq.get(x.viaje.acopladoId) ?? "" : "—", x.viaje.chofer ?? "—", x.viaje.cliente, `${x.viaje.origen} → ${x.viaje.destino}`,
    x.viaje.retorno ? NOMBRE_RETORNO[x.viaje.retorno] : x.viaje.idaId ? "Es un retorno" : "—",
    x.kmIda, x.kmRetorno, x.kmTotal, x.kmCargados, x.kmVacios, n(x.ingresoIda), n(x.ingresoRetorno),
    n(x.combustible), n(x.peajes), n(x.viaticos), n(x.comision.add(x.otros)), n(x.resultado), n(x.ingresoKm), n(x.costoKm), n(x.resultadoKm),
    [x.alerta, x.combustibleEstimado.gt(0) ? `combustible estimado ${x.combustibleEstimado.toFixed(0)}` : null].filter(Boolean).join(" · ") || null,
  ]);
  const s = (k: keyof (typeof fs)[number]) => n(fs.reduce((a, x) => a.add(x[k] as Decimal), new Decimal(0)));
  const k = (f: (x: (typeof fs)[number]) => number) => fs.reduce((a, x) => a + f(x), 0);
  const totales: Celda[] = ["Total", `${fs.length} viaje(s)`, null, null, null, null, null, null, k((x) => x.kmIda), k((x) => x.kmRetorno), k((x) => x.kmTotal), k((x) => x.kmCargados), k((x) => x.kmVacios), s("ingresoIda"), s("ingresoRetorno"), s("combustible"), s("peajes"), s("viaticos"), n(fs.reduce((a, x) => a.add(x.comision).add(x.otros), new Decimal(0))), s("resultado"), null, null, null, null];
  return {
    columnas, filas, totales, alertas: fs.filter((x) => x.alerta).length,
    notas: [
      "Resultado del viaje = ingresos − costos directos (combustible, peajes, viáticos, comisión y otros gastos del viaje). Los costos fijos y la depreciación están en el estado de resultados del equipo.",
      "Combustible: el cargado al viaje es real; si no hay, se estima con el $/km del tractor en el mes (cargas sin viaje ÷ km) × km del viaje, incluido el regreso vacío. Regreso vacío sin km cargados: se toman los km de la ida.",
    ],
  };
}

export function tablaEvolucion(c: Consulta, d: Datos): ResultadoReporte & { serie: { mes: string; ingresos: number; costos: number; ebit: number }[] } {
  const clave = c.nivel === "flota" ? null : c.fila;
  const ev = evolucionMensual(d.meses, c.nivel, clave, d.cat, c.f);
  const columnas: Columna[] = [{ titulo: "Mes" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Variables", tipo: "pesos" }, { titulo: "Fijos", tipo: "pesos" }, { titulo: "Depreciación", tipo: "pesos" }, { titulo: "EBIT", tipo: "pesos" }, { titulo: "Rentab. %", tipo: "numero" }, { titulo: "Km", tipo: "numero" }, { titulo: "Result./km", tipo: "pesos" }, { titulo: "Viajes", tipo: "numero" }, { titulo: "Cierre" }];
  const filas: Celda[][] = ev.map((m) => [etiquetaMes(m.mes), n(m.resumen.ingresos), n(m.resumen.variables), n(m.resumen.fijos), n(m.resumen.depreciacion), n(m.resumen.ebit), m.resumen.rentabilidad ? Number(m.resumen.rentabilidad) : null, m.ind.km || null, n(m.indicadores.resultadoKm), m.ind.viajes, m.cerrado ? "Cerrado" : "Abierto"]);
  return { columnas, filas, serie: ev.map((m) => ({ mes: m.mes, ingresos: Number(m.resumen.ingresos), costos: Number(m.resumen.costos), ebit: Number(m.resumen.ebit) })) };
}

export const TITULO_VISTA = { estado: "Estado de resultados", viajes: "Rentabilidad por viaje", comparativo: "Comparativo de flota", evolucion: "Evolución mensual" } as const;
