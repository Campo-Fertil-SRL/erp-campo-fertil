// Cálculos puros de viajes (sin base de datos): testeables y reutilizables.
import { Decimal } from "decimal.js";

export const ESTADOS_VIAJE = [
  { codigo: "PENDIENTE", nombre: "Pendiente", color: "gray", estadoEquipo: null },
  { codigo: "ASIGNADO", nombre: "Asignado", color: "blue", estadoEquipo: "En viaje" },
  { codigo: "CARGANDO", nombre: "Cargando", color: "purple", estadoEquipo: "En viaje" },
  { codigo: "EN_VIAJE", nombre: "En viaje", color: "blue", estadoEquipo: "En viaje" },
  { codigo: "EN_DESTINO", nombre: "En destino", color: "purple", estadoEquipo: "En viaje" },
  { codigo: "DESCARGANDO", nombre: "Descargando", color: "purple", estadoEquipo: "Descargando" },
  { codigo: "RETORNANDO", nombre: "Retornando", color: "amber", estadoEquipo: "Disponible" },
  { codigo: "FINALIZADO", nombre: "Finalizado", color: "green", estadoEquipo: "Disponible" },
  { codigo: "CANCELADO", nombre: "Anulado", color: "red", estadoEquipo: "Disponible" },
] as const;
export type EstadoViaje = (typeof ESTADOS_VIAJE)[number]["codigo"];

export const ESTADOS_ACTIVOS: EstadoViaje[] = ["ASIGNADO", "CARGANDO", "EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO"];
export const ESTADOS_CERRADOS: EstadoViaje[] = ["FINALIZADO", "CANCELADO"];

/**
 * FB-312: el N° de la carta de porte. Una CTG (10 dígitos o más) es única en todo el sistema; cualquier otro número es
 * un remito, que se puede repetir entre clientes pero no para el mismo cliente.
 */
export const esCtg = (t: string | null | undefined) => /^\d{10,}$/.test((t ?? "").replace(/[\s.-]/g, ""));
export const claveCartaPorte = (t: string) => (esCtg(t) ? t.replace(/\D/g, "") : t.trim().replace(/\s+/g, " ").toUpperCase());

export const infoEstado = (c: string) => ESTADOS_VIAJE.find((e) => e.codigo === c) ?? ESTADOS_VIAJE[0];

/**
 * FB-172: estado de la unidad (tractor y acoplado) según su viaje: «En viaje» cuando se le carga un viaje; «Cargado»
 * cuando el viaje ya tiene las toneladas de origen; «Descargando»; y «Disponible» cuando completó la descarga
 * (retornando o finalizado) o el viaje se anuló. Un viaje pendiente no cambia el estado.
 */
export function estadoEquipoDeViaje(estado: string, toneladas: { toString(): string } | number | null | undefined): string | null {
  if (["ASIGNADO", "CARGANDO", "EN_VIAJE", "EN_DESTINO"].includes(estado)) return toneladas != null && Number(toneladas.toString()) > 0 ? "Cargado" : "En viaje";
  if (estado === "DESCARGANDO") return "Descargando";
  if (["RETORNANDO", "FINALIZADO", "CANCELADO"].includes(estado)) return "Disponible";
  return null;
}

export const RETORNO = {
  PENDIENTE: { nombre: "Retorno pendiente", color: "amber" },
  CONFIRMADO: { nombre: "Retorno confirmado", color: "green" },
  VACIO: { nombre: "Regreso vacío", color: "orange" },
  SIN_RETORNO: { nombre: "Sin retorno", color: "gray" },
  ANULADO: { nombre: "Retorno anulado", color: "red" }, // se canceló el viaje de retorno (FB-047)
  NO_APLICA: { nombre: "—", color: "gray" },
} as const;

/** Modalidades de las tarifas que se cargan en cada viaje (cliente y fletero). POR_KM queda solo para viajes viejos. */
export const MODALIDADES_TARIFA = [
  { valor: "POR_TONELADA", etiqueta: "$ por tonelada" },
  { valor: "POR_VIAJE", etiqueta: "$ por viaje" },
];
/** Tarifa del chofer (equipos propios). */
export const MODALIDADES_CHOFER = [
  { valor: "TONELADA", etiqueta: "$ por tonelada" },
  { valor: "FACTURACION", etiqueta: "% de la facturación" },
  { valor: "VIAJE", etiqueta: "$ por viaje" },
];

/** Toneladas sobre las que se calculan las tarifas: las de aforo si el viaje se afora (FB-144); si no, las de destino
 *  (descarga) y, si todavía no están, las de origen. */
export function toneladasLiquidables(origen: Decimal.Value | { toString(): string } | null | undefined, destino: Decimal.Value | { toString(): string } | null | undefined, aforo?: Decimal.Value | { toString(): string } | null): string | null {
  if (aforo != null && Number(aforo.toString()) > 0) return aforo.toString();
  const v = destino ?? origen;
  return v == null ? null : v.toString();
}

/** Diferencia destino − origen (merma si es negativa) y su porcentaje sobre origen. */
/** Toneladas de aforo que rigen para un viaje guardado (solo si está tildado «Se afora»). */
export const aforoDe = (v: { aforo: boolean; toneladasAforo: { toString(): string } | null }) => (v.aforo && v.toneladasAforo ? v.toneladasAforo.toString() : null);

export function diferenciaToneladas(origen: Decimal.Value | { toString(): string } | null | undefined, destino: Decimal.Value | { toString(): string } | null | undefined) {
  if (origen == null || destino == null) return null;
  const o = new Decimal(origen.toString());
  const dif = new Decimal(destino.toString()).sub(o);
  return { diferencia: dif.toDecimalPlaces(4), porcentaje: o.isZero() ? null : dif.div(o).mul(100).toDecimalPlaces(2) };
}

/**
 * Transiciones permitidas: siempre hacia adelante (se pueden saltear pasos intermedios),
 * o a CANCELADO desde cualquier estado no cerrado. Nunca se sale de un estado cerrado.
 */
export function puedeTransicionar(desde: string, hacia: string): boolean {
  if (desde === hacia) return false;
  if (ESTADOS_CERRADOS.includes(desde as EstadoViaje)) return false;
  if (hacia === "CANCELADO") return true;
  const orden = ESTADOS_VIAJE.map((e) => e.codigo as string);
  const i = orden.indexOf(desde);
  const j = orden.indexOf(hacia);
  return i >= 0 && j > i && hacia !== "CANCELADO";
}

export interface TarifaCandidata {
  id: number;
  modalidad: string;
  valor: Decimal | string | number;
  clienteId: number | null;
  origenId: number | null;
  destinoId: number | null;
  productoId: number | null;
  zonaId: number | null;
  vigenciaDesde: Date;
  vigenciaHasta: Date | null;
  activo: boolean;
}

export interface CriteriosTarifa {
  clienteId: number;
  origenId: number;
  destinoId: number;
  productoId: number | null;
  zonaDestinoId: number | null;
  fecha: Date;
}

/**
 * Elige la tarifa aplicable: vigente a la fecha del viaje, cuyos criterios
 * informados coinciden todos, y de ellas la MÁS ESPECÍFICA (más criterios).
 * Empate: la de vigencia más reciente.
 */
export function resolverTarifa<T extends TarifaCandidata>(tarifas: T[], c: CriteriosTarifa): T | null {
  const f = c.fecha.getTime();
  const pares: [keyof TarifaCandidata, number | null][] = [
    ["clienteId", c.clienteId],
    ["origenId", c.origenId],
    ["destinoId", c.destinoId],
    ["productoId", c.productoId],
    ["zonaId", c.zonaDestinoId],
  ];
  let mejor: T | null = null;
  let mejorPuntaje = -1;
  for (const t of tarifas) {
    if (!t.activo) continue;
    if (t.vigenciaDesde.getTime() > f) continue;
    if (t.vigenciaHasta && t.vigenciaHasta.getTime() < f) continue;
    let puntaje = 0;
    let coincide = true;
    for (const [k, v] of pares) {
      const tv = t[k] as number | null;
      if (tv === null || tv === undefined) continue;
      if (tv !== v) {
        coincide = false;
        break;
      }
      puntaje++;
    }
    if (!coincide) continue;
    if (puntaje > mejorPuntaje || (puntaje === mejorPuntaje && mejor && t.vigenciaDesde > mejor.vigenciaDesde)) {
      mejor = t;
      mejorPuntaje = puntaje;
    }
  }
  return mejor;
}

const d = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Importe a facturar según la modalidad de la tarifa. POR_KM usa km cargados (o estimados si aún no hay). */
export function calcularImporte(modalidad: string | null, valor: Decimal.Value | null, v: { toneladas?: Decimal.Value | null; kmCargados?: number | null; kmEstimados?: number | null }): Decimal {
  if (!modalidad || valor === null || valor === undefined) return new Decimal(0);
  switch (modalidad) {
    case "POR_TONELADA":
      return r2(d(valor).mul(d(v.toneladas)));
    case "POR_KM":
      return r2(d(valor).mul(v.kmCargados ?? v.kmEstimados ?? 0));
    case "POR_VIAJE":
      return r2(d(valor));
    default:
      return new Decimal(0);
  }
}

export function calcularComision(importe: Decimal.Value, porcentaje: Decimal.Value | null | undefined): Decimal {
  if (porcentaje === null || porcentaje === undefined) return new Decimal(0);
  return r2(d(importe).mul(d(porcentaje)).div(100));
}

export interface ResultadoViaje {
  ingreso: Decimal;
  fletero: Decimal;
  combustible: Decimal;
  peajes: Decimal;
  viaticos: Decimal;
  otros: Decimal;
  comision: Decimal;
  costoTotal: Decimal;
  margen: Decimal;
  margenPorc: Decimal | null;
}

/**
 * Resultado económico del viaje con su composición (trazabilidad):
 * ingreso = tarifa cliente; costos = fletero (equipos de terceros) + chofer (equipos propios) + gastos + combustible.
 */
export function resultadoViaje(v: { importe: Decimal.Value; comisionImporte: Decimal.Value; estado: string; fleteroImporte?: Decimal.Value | null }, gastos: { tipo: string; importe: Decimal.Value; anulado: boolean }[], combustibleCargado: Decimal.Value = 0): ResultadoViaje {
  const suma = (tipo: string) => gastos.filter((g) => !g.anulado && g.tipo === tipo).reduce((a, g) => a.add(d(g.importe)), new Decimal(0));
  const cancelado = v.estado === "CANCELADO";
  const ingreso = cancelado ? new Decimal(0) : d(v.importe);
  const fletero = cancelado ? new Decimal(0) : d(v.fleteroImporte ?? 0);
  const comision = cancelado ? new Decimal(0) : d(v.comisionImporte);
  const peajes = suma("PEAJE");
  const viaticos = suma("VIATICO");
  // Otros: «Otro» y los tipos agregados después (carga y descarga, reparación en viaje — FB-161)
  const otros = gastos.filter((g) => !g.anulado && g.tipo !== "PEAJE" && g.tipo !== "VIATICO").reduce((a, g) => a.add(d(g.importe)), new Decimal(0));
  const combustible = d(combustibleCargado); // cargas de combustible imputadas al viaje (Etapa 5)
  const costoTotal = fletero.add(peajes).add(viaticos).add(otros).add(comision).add(combustible);
  const margen = ingreso.sub(costoTotal);
  return { ingreso, fletero, combustible, peajes, viaticos, otros, comision, costoTotal, margen, margenPorc: ingreso.isZero() ? null : r2(margen.div(ingreso).mul(100)) };
}

export interface KmViaje {
  kmReales: number | null;
  kmEstimados: number | null;
  kmCargados: number | null;
  kmVacios: number | null;
}

/** Km de un viaje: si no se informó el desglose, un viaje con carga cuenta todo como cargado. */
export function kmDe(v: KmViaje): { total: number; cargados: number; vacios: number } {
  const total = v.kmReales ?? v.kmCargados ?? v.kmEstimados ?? 0; // FB-109: sin km reales, los CTG/RTO
  const cargados = v.kmCargados ?? (v.kmVacios !== null ? Math.max(0, total - v.kmVacios) : total);
  const vacios = v.kmVacios ?? Math.max(0, total - cargados);
  return { total, cargados, vacios };
}

/**
 * Circuito ida + vuelta. Si la vuelta fue "regreso vacío" (sin viaje de retorno),
 * sus km (kmVaciosRegreso) se suman como vacíos.
 */
export function circuito(ida: KmViaje & { ingreso: Decimal.Value; costo: Decimal.Value }, vuelta: (KmViaje & { ingreso: Decimal.Value; costo: Decimal.Value }) | null, kmVaciosRegreso = 0) {
  const a = kmDe(ida);
  const b = vuelta ? kmDe(vuelta) : { total: kmVaciosRegreso, cargados: 0, vacios: kmVaciosRegreso };
  const total = a.total + b.total;
  const cargados = a.cargados + b.cargados;
  const vacios = a.vacios + b.vacios;
  const ingresoIda = d(ida.ingreso);
  const ingresoVuelta = d(vuelta?.ingreso ?? 0);
  const costos = d(ida.costo).add(d(vuelta?.costo ?? 0));
  return {
    kmTotales: total,
    kmCargados: cargados,
    kmVacios: vacios,
    porcentajeProductivo: total ? Math.round((cargados / total) * 1000) / 10 : null,
    ingresoIda,
    ingresoVuelta,
    costos,
    margen: ingresoIda.add(ingresoVuelta).sub(costos),
  };
}

/** Recorrido excepcionalmente largo: supera el máximo de la zona o los km estimados + tolerancia. */
export function recorridoExcesivo(v: { kmEstimados: number | null; kmReales: number | null }, kmMaximoZona: number | null, toleranciaPorc: number): string | null {
  const km = v.kmReales ?? v.kmEstimados;
  if (km !== null && kmMaximoZona !== null && km > kmMaximoZona) return `Recorrido de ${km} km supera el máximo esperado para la zona (${kmMaximoZona} km)`;
  if (v.kmReales !== null && v.kmEstimados && v.kmReales > v.kmEstimados * (1 + toleranciaPorc / 100))
    return `Km reales (${v.kmReales}) superan en más de ${toleranciaPorc}% a los estimados (${v.kmEstimados})`;
  return null;
}

export const numeroViaje = (n: number) => `V-${String(n).padStart(5, "0")}`;

// ───────── Comisión del chofer (Etapa 4) ─────────

export const BASES_COMISION = [
  { valor: "FACTURACION", etiqueta: "% sobre la facturación del viaje" },
  { valor: "TONELADA", etiqueta: "$ por tonelada" },
  { valor: "KM", etiqueta: "$ por km" },
  { valor: "VIAJE", etiqueta: "$ fijo por viaje" },
];

export interface ReglaCandidata {
  id: number;
  base: string;
  valor: Decimal.Value | { toString(): string };
  choferId: number | null;
  clienteId: number | null;
  productoId: number | null;
  zonaId: number | null;
  kmDesde: number | null;
  kmHasta: number | null;
  vigenciaDesde: Date;
  vigenciaHasta: Date | null;
  activo: boolean;
}

/** Regla vigente más específica (chofer, cliente, producto, zona y rango de km cuentan como criterios). */
export function resolverReglaComision<T extends ReglaCandidata>(reglas: T[], c: { choferId: number; clienteId: number; productoId: number | null; zonaId: number | null; km: number | null; fecha: Date }): T | null {
  let mejor: T | null = null;
  let puntos = -1;
  for (const r of reglas) {
    if (!r.activo || r.vigenciaDesde > c.fecha || (r.vigenciaHasta && r.vigenciaHasta < c.fecha)) continue;
    let p = 0;
    const coincide = (a: number | null, b: number | null) => a === null || (p++, a === b);
    if (!coincide(r.choferId, c.choferId) || !coincide(r.clienteId, c.clienteId) || !coincide(r.productoId, c.productoId) || !coincide(r.zonaId, c.zonaId)) continue;
    if (r.kmDesde !== null || r.kmHasta !== null) {
      if (c.km === null) continue;
      if ((r.kmDesde !== null && c.km < r.kmDesde) || (r.kmHasta !== null && c.km >= r.kmHasta)) continue;
      p++;
    }
    if (p > puntos || (p === puntos && mejor && r.vigenciaDesde > mejor.vigenciaDesde)) {
      mejor = r;
      puntos = p;
    }
  }
  return mejor;
}

/** Comisión según la base: % de la facturación, $/t, $/km (cargados, reales o estimados) o $ por viaje. */
export function comisionViaje(base: string | null, valor: Decimal.Value | null, v: { importe: Decimal.Value; toneladas?: Decimal.Value | null; kmCargados?: number | null; kmReales?: number | null; kmEstimados?: number | null }): Decimal {
  if (!base || valor === null || valor === undefined) return new Decimal(0);
  const val = new Decimal(valor);
  switch (base) {
    case "FACTURACION":
      return new Decimal(v.importe).mul(val).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    case "TONELADA":
      return new Decimal(v.toneladas ?? 0).mul(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    case "KM":
      return new Decimal(v.kmCargados ?? v.kmReales ?? v.kmEstimados ?? 0).mul(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    case "VIAJE":
      return val.toDecimalPlaces(2);
    default:
      return new Decimal(0);
  }
}

/**
 * FB-211: datos que le faltan a un viaje en curso para quedar completo (se avisa en el tablero de transporte):
 * toneladas de origen, la descarga (toneladas en destino), la tarifa al cliente y el CTG / remito.
 */
export function faltantesViaje(v: { toneladas: unknown; toneladasDestino: unknown; tarifaValor: unknown; importeManual?: boolean; cartaPorte: string | null; viajeIdaId?: number | null }): string[] {
  const vacio = (x: unknown) => x === null || x === undefined || Number(String(x)) <= 0;
  return [
    vacio(v.toneladas) && "toneladas de origen",
    vacio(v.toneladasDestino) && "descarga",
    vacio(v.tarifaValor) && !v.importeManual && "tarifa",
    !v.cartaPorte?.trim() && "CTG / remito",
  ].filter((x): x is string => !!x);
}

/** FB-318: toneladas de descarga del viaje: las del aforo si se afora (y están cargadas), si no las de destino. */
export function toneladasDescarga(v: { aforo?: boolean | null; toneladasAforo?: { toString(): string } | null; toneladasDestino?: { toString(): string } | null }): { t: string | null; aforo: boolean } {
  if (v.aforo && v.toneladasAforo != null) return { t: v.toneladasAforo.toString(), aforo: true };
  return { t: v.toneladasDestino != null ? v.toneladasDestino.toString() : null, aforo: false };
}
