// Estado de resultados agrícola por campo y campaña (FB-084, ampliado en FB-262).
//   A. Ingresos: valor de la producción (cada cosecha valorizada: lo que entra en contratos fijados a su precio, lo
//      demás a la cotización del día de la cosecha; FB-232) + otros ingresos de la campaña (servicios, seguros…).
//   B. Costos directos (de un cultivo / lote): insumos de las labores por categoría del artículo, labores (servicio o
//      ha × precio por ha vigente), combustible de las labores, gastos agrícolas repartidos a las siembras, comisión de
//      ingenieros, fletes de cosecha (FB-262: camión propio a la tarifa del viaje, de tercero lo pagado al fletero),
//      servicios de planta del cereal propio (FB-165) y gastos que cobra el comprador (FB-261, por las toneladas que
//      cada cosecha entregó a ese contrato).
//   C. Costos indirectos: arrendamiento (parte agrícola, FB-080), personal, luz, internet, impuestos, seguros
//      generales, administración, mantenimiento… Los gastos de la campaña con campo son de ese campo; sin campo se
//      reparten según el criterio de cada gasto (FB-262: ha sembradas, ha totales, cantidad de lotes, % manual o sin
//      repartir, que queda a la vista como «sin imputar»).
//   Resultado operativo = A − B − C (sin costos financieros). Todo por lo devengado (fecha del movimiento), no por lo
//   pagado: los pagos no cambian el resultado.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { razonesSociales, rsEfectiva } from "../razonesSociales";
import { cargarTabla, enMoneda, type TablaCotizaciones } from "../cotizaciones";
import { asignacionCosechas, nombreConceptoGasto, serviciosPorContrato, tnEgreso, type ParteCosecha } from "../planta/contratos";
import { costosCampania, separarGanaderia, type Importe } from "./arrendamiento";
import { limitesCiclo } from "./ocupacion";

const d = (v: { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type GrupoAgro = "A" | "B" | "C";
export const GRUPOS_AGRO: Record<GrupoAgro, string> = { A: "Ingresos", B: "Costos directos", C: "Costos indirectos" };

export const LINEAS_AGRO = [
  ["ingreso", "Ingreso por granos (producción valorizada)", "A"],
  ["otrosIngresos", "Otros ingresos (servicios, seguros, compensaciones)", "A"],
  ["semilla", "Semilla", "B"],
  ["fertilizante", "Fertilizantes", "B"],
  ["herbicida", "Herbicidas y fitosanitarios", "B"],
  ["movSuelo", "Movimiento de suelo previo", "B"],
  ["laborSiembra", "Labor de siembra", "B"],
  ["comFumigadores", "Comisión fumigadores (pulverización)", "B"],
  ["comFertilizadores", "Comisión fertilizadores", "B"],
  ["comDrones", "Comisión drones", "B"],
  ["laborCosecha", "Labor de cosecha", "B"],
  ["serviciosTerceros", "Servicios de terceros (otras labores contratadas)", "B"],
  ["combustible", "Combustible", "B"],
  ["flete", "Fletes (cosecha e ingreso / egreso de planta)", "B"],
  ["planta", "Servicios de planta (secado, paritaria…)", "B"],
  ["comercializacion", "Servicios del comprador (comisión, flete largo, laboratorio, paritaria, secada…)", "B"],
  ["descuentoFactor", "Descuentos por factor (calidad)", "B"], // FB-426
  ["seguros", "Seguros del cultivo", "B"],
  ["comIngenieros", "Comisión ingenieros", "B"],
  ["otros", "Otros costos directos", "B"],
  ["arrendamiento", "Arrendamiento", "C"],
  ["manoObra", "Mano de obra (personal)", "C"],
  ["mantenimiento", "Mantenimiento de instalaciones", "C"],
  ["impuestos", "Impuestos y tasas", "C"],
  ["segurosGenerales", "Seguros generales", "C"],
  ["administracion", "Administración", "C"],
  ["luz", "Luz", "C"],
  ["internet", "Internet", "C"],
  ["combustiblesVarios", "Combustibles varios", "C"],
  ["otrosIndirectos", "Otros gastos indirectos", "C"],
] as const;
export type LineaAgro = (typeof LINEAS_AGRO)[number][0];
export const GRUPO_LINEA = Object.fromEntries(LINEAS_AGRO.map(([k, , g]) => [k, g])) as Record<LineaAgro, GrupoAgro>;
export const NOMBRE_LINEA = Object.fromEntries(LINEAS_AGRO.map(([k, n]) => [k, n])) as Record<LineaAgro, string>;
export const esIngreso = (l: LineaAgro) => GRUPO_LINEA[l] === "A";

/** Rubros de los gastos (e ingresos) de la campaña que no son de un cultivo. */
export const RUBROS_CICLO: Record<string, string> = {
  MANO_DE_OBRA: "Mano de obra", LUZ: "Luz", INTERNET: "Internet", COMBUSTIBLES_VARIOS: "Combustibles varios", SERVICIOS_TERCEROS: "Servicios de terceros",
  IMPUESTOS: "Impuestos y tasas", SEGUROS: "Seguros generales", ADMINISTRACION: "Administración", MANTENIMIENTO: "Mantenimiento de instalaciones", OTRO: "Otros",
  ING_SERVICIOS: "Ingreso: servicios prestados", ING_SEGUROS: "Ingreso: cobro de seguros", ING_COMPENSACIONES: "Ingreso: compensaciones / otros",
};
const LINEA_RUBRO: Record<string, LineaAgro> = {
  MANO_DE_OBRA: "manoObra", LUZ: "luz", INTERNET: "internet", COMBUSTIBLES_VARIOS: "combustiblesVarios", SERVICIOS_TERCEROS: "serviciosTerceros",
  IMPUESTOS: "impuestos", SEGUROS: "segurosGenerales", ADMINISTRACION: "administracion", MANTENIMIENTO: "mantenimiento", OTRO: "otrosIndirectos",
  ING_SERVICIOS: "otrosIngresos", ING_SEGUROS: "otrosIngresos", ING_COMPENSACIONES: "otrosIngresos",
};
export const lineaDeRubro = (rubro: string): LineaAgro => LINEA_RUBRO[rubro] ?? "otrosIndirectos";

/** FB-262: criterios para repartir un gasto de la campaña que no tiene campo. */
export const CRITERIOS_REPARTO: Record<string, string> = {
  HA_SEMBRADAS: "Por ha sembradas", HA_TOTALES: "Por ha totales del campo", LOTES: "Por cantidad de lotes sembrados", MANUAL: "Por % manual", SIN_REPARTIR: "Sin repartir (queda sin imputar)",
};

/** Insumo → línea, por la categoría del artículo. */
export function lineaDeArticulo(categoria: string | null): LineaAgro {
  switch ((categoria ?? "").toUpperCase()) {
    case "SEMILLA": case "INOCULANTE": return "semilla";
    case "HERBICIDA": case "FUNGICIDA": case "INSECTICIDA": return "herbicida";
    case "FERTILIZANTE": return "fertilizante";
    default: return "otros";
  }
}

/** Tipo de labor → línea (null = según tenga contratista: servicios de terceros u otros). */
export function lineaDeLabor(nombre: string): LineaAgro | null {
  const n = norm(nombre);
  if (/dron/.test(n)) return "comDrones";
  if (/fumig|pulveriz/.test(n)) return "comFumigadores";
  if (/fertiliz/.test(n)) return "comFertilizadores";
  if (/suelo|rastr|disco|cincel|labranza|arad|escarific|rolo/.test(n)) return "movSuelo";
  if (/cosech|trilla/.test(n)) return "laborCosecha";
  if (/siembr/.test(n)) return "laborSiembra";
  return null;
}

/** Categoría de gasto agrícola → línea (por nombre; las categorías son configurables). */
export function lineaDeCategoria(nombre: string): LineaAgro {
  const n = norm(nombre);
  const reglas: [RegExp, LineaAgro][] = [
    [/combustibles? varios/, "combustiblesVarios"], [/combustib|gasoil|gas oil|nafta/, "combustible"], [/semill/, "semilla"], [/suelo/, "movSuelo"],
    [/herbic|agroquim|fitosan|fungic|insectic/, "herbicida"], [/fertiliz/, "fertilizante"], [/mano de obra|sueldo|jornal/, "manoObra"],
    [/\bluz\b|electric|energia/, "luz"], [/internet/, "internet"], [/arrend|alquiler/, "arrendamiento"], [/ingenier|agronom|asesor/, "comIngenieros"],
    [/seguro/, "seguros"], [/impuest|tasa/, "impuestos"], [/flete/, "flete"], [/secad|acondicion|zarand/, "planta"], [/cosech/, "laborCosecha"],
    [/dron/, "comDrones"], [/fumig/, "comFumigadores"], [/servicio|tercer|contrat/, "serviciosTerceros"],
  ];
  return reglas.find(([re]) => re.test(n))?.[1] ?? "otros";
}

/** Precio por ha vigente de un tipo de labor en una fecha (el último con «desde» ≤ fecha). */
export function precioHaVigente(tarifas: { tipoLaborId: number; desde: Date; precioHa: { toString(): string } }[], tipoLaborId: number, fecha: Date): Decimal | null {
  const t = tarifas.filter((x) => x.tipoLaborId === tipoLaborId && x.desde <= fecha).sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
  return t ? d(t.precioHa) : null;
}

/**
 * Reparte un importe según pesos, en centavos, sin perder ni sumar nada: el redondeo va al último (rule 4 de FB-262:
 * el importe original se conserva y la suma de las partes es exactamente ese importe).
 */
export function repartir<K>(importe: Decimal, pesos: { clave: K; peso: Decimal }[]): { clave: K; importe: Decimal; pct: Decimal }[] {
  const conPeso = pesos.filter((p) => p.peso.gt(0));
  const total = conPeso.reduce((a, p) => a.add(p.peso), new Decimal(0));
  if (total.isZero()) return [];
  let acum = new Decimal(0);
  return conPeso.map((p, i) => {
    const parte = i === conPeso.length - 1 ? r2(importe).sub(acum) : r2(importe.mul(p.peso).div(total));
    acum = acum.add(parte);
    return { clave: p.clave, importe: parte, pct: p.peso.div(total).mul(100) };
  });
}

/** Dónde está imputado un movimiento: siembra (cultivo de un lote) o, si no, solo el campo. */
export interface Imputacion { siembraId: number | null; loteId: number | null; lote: string | null; cultivo: string | null }
export interface ItemAgro extends Partial<Imputacion> {
  linea: LineaAgro; ars: Decimal; usd: Decimal | null; fecha: Date | null; detalle: string; href?: string;
  /** FB-262: si es una parte de un gasto repartido: el importe original y cómo se repartió */
  original?: Decimal; reparto?: string;
  /** FB-384: toneladas (en el ingreso por granos) */
  tn?: Decimal;
}
export interface LineaResultado { ars: Decimal; usd: Decimal | null; items: ItemAgro[] }
export interface CosechaInfo { id: number; fecha: Date; tn: Decimal; ingreso: Decimal; precioTn: Decimal | null; origen: "CONTRATO" | "COTIZACION" | "MANUAL" | "SIN_PRECIO"; detalle: string | null; partes: ParteCosecha[]; cot: Decimal | null; cotFecha: Date | null }
export interface SiembraInfo extends Imputacion { siembraId: number; campoId: number; campo: string; ha: Decimal; haSembrada: Decimal; haCosechada: Decimal | null; estado: string; cosechas: CosechaInfo[] }
export interface EstadoCampo {
  campoId: number; campo: string; ha: Decimal; lineas: Record<LineaAgro, LineaResultado>;
  ingresos: Importe; directos: Importe; indirectos: Importe; costos: Importe; resultado: Importe; avisos: string[];
}

const item = (linea: LineaAgro, ars: Decimal, fecha: Date | null, detalle: string, tabla: TablaCotizaciones, extra: Partial<ItemAgro> = {}): ItemAgro =>
  ({ linea, ars: r2(ars), usd: ars.isZero() ? new Decimal(0) : fecha ? enMoneda(r2(ars), fecha, "USD", tabla) : null, fecha, detalle, ...extra });
const fmt = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");
const fmtN = (v: Decimal, dec = 2) => v.toDecimalPlaces(dec).toNumber().toLocaleString("es-AR", { maximumFractionDigits: dec });

function armarLineas(items: ItemAgro[]): Record<LineaAgro, LineaResultado> {
  return Object.fromEntries(LINEAS_AGRO.map(([k]) => {
    const its = items.filter((i) => i.linea === k && !i.ars.isZero());
    return [k, { ars: r2(its.reduce((a, i) => a.add(i.ars), new Decimal(0))), usd: its.some((i) => i.usd === null) ? null : r2(its.reduce((a, i) => a.add(i.usd!), new Decimal(0))), items: its }];
  })) as Record<LineaAgro, LineaResultado>;
}
/** Ingresos, directos, indirectos, costos y resultado de un conjunto de líneas. */
export function totalesLineas(lineas: Record<LineaAgro, Importe>) {
  const de = (g: GrupoAgro) => sumaImportes(LINEAS_AGRO.filter(([, , x]) => x === g).map(([k]) => lineas[k]));
  const ingresos = de("A"), directos = de("B"), indirectos = de("C");
  const costos = sumaImportes([directos, indirectos]);
  return { ingresos, directos, indirectos, costos, resultado: resta(ingresos, costos) };
}

/** Estado de resultados de cada campo con siembras en la campaña (ciclo), lo que quedó sin imputar y el total. */
export async function estadoAgricola(ciclo: string, opciones: { hoy?: Date; rs?: number | null; ingreso?: "contratos" | "produccion" } = {}) {
  // FB-385: «contratos» = el ingreso por granos es solo lo aplicado a contratos; «produccion» = toda la producción valorizada
  const soloContratos = opciones.ingreso === "contratos";
  const rs = opciones.rs ?? null;
  const lim = limitesCiclo(ciclo);
  const [base, tabla, tarifas, gastosTodos, rss, asign] = await Promise.all([
    costosCampania(ciclo, { hoy: opciones.hoy, rs }),
    cargarTabla(),
    prisma.tarifaLaborHa.findMany(),
    prisma.gastoAgroCiclo.findMany({ where: { ciclo, anulado: false }, include: { campo: true, razonSocial: { select: { nombre: true } } }, orderBy: { fecha: "asc" } }),
    razonesSociales(),
    asignacionCosechas(),
  ]);
  // FB-179: con filtro de razón social, solo los gastos imputados a ella (vacío = la predeterminada)
  const deRs = (id: number | null) => !rs || rsEfectiva(id, rss.predeterminada) === rs;
  const gastosCiclo = gastosTodos.filter((g) => deRs(g.razonSocialId));
  // FB-165: servicios de planta del cereal propio (no se facturan): gasto del campo en la campaña
  const planta = (await prisma.ingresoPlanta.findMany({
    where: { anulado: false, operacion: "PROPIO", campoId: { not: null }, netoServicios: { gt: 0 } },
    include: { campania: { select: { ciclo: true, nombre: true } }, producto: { select: { nombre: true } }, lote: { select: { nombre: true } } },
  })).filter((i) => (i.campania ? (i.campania.ciclo ?? /\d{4}\/\d{4}/.exec(i.campania.nombre)?.[0]) === ciclo : !!lim && i.fecha >= lim.ini && i.fecha < lim.fin));
  const usosCultivo = base.campos.flatMap((c) => c.usos.filter((u) => u.tipo === "CULTIVO" && u.siembraId));
  const siembras = await prisma.siembra.findMany({
    where: { id: { in: usosCultivo.map((u) => u.siembraId!) } },
    include: {
      cultivo: true, lote: true,
      cosechas: { where: { activo: true }, orderBy: [{ fecha: "asc" }, { id: "asc" }] },
      labores: { where: { anulada: false }, include: { tipoLabor: true, contratista: true, consumos: { include: { articulo: true } }, insumosManuales: true, cargasCombustible: { where: { activo: true } } } },
      distribuciones: { where: { gasto: { anulado: false } }, include: { gasto: { include: { categoria: true } } } },
      comisiones: { where: { estado: { not: "ANULADA" } } },
    },
  });
  const campoIds = base.campos.map((c) => c.campoId);
  const cosechaIds = siembras.flatMap((s) => s.cosechas.map((c) => c.id));
  const [viajes, liquidaciones, camposDatos, gastosAgro, egresosPlanta, laboresSinSiembra, serviciosCtg, egresosServicios] = await Promise.all([
    // FB-262: fletes de la cosecha (de una cosecha de estas siembras, o grano propio que sale de estos campos en la campaña)
    prisma.viaje.findMany({
      where: { estado: { not: "CANCELADO" }, OR: [
        { cosechaId: { in: cosechaIds } },
        ...(lim ? [{ cosechaId: null, mercaderiaPropia: true, campoId: { in: campoIds }, fecha: { gte: lim.ini, lt: lim.fin } }] : []),
        // FB-279: el viaje que trajo el cereal propio a la planta (ingreso a planta de estos campos en la campaña)
        { ingresoPlanta: { anulado: false, operacion: "PROPIO", campoId: { in: campoIds }, OR: [{ campania: { OR: [{ ciclo }, { ciclo: null, nombre: { contains: ciclo } }] } }, ...(lim ? [{ campaniaId: null, fecha: { gte: lim.ini, lt: lim.fin } }] : [])] } },
      ] },
      include: { gastos: { where: { anulado: false } }, cosecha: { select: { siembraId: true } }, origen: { select: { nombre: true } }, destino: { select: { nombre: true } }, camion: { select: { patente: true, interno: true } }, ingresoPlanta: { select: { numero: true, campoId: true, loteId: true, producto: { select: { nombre: true } }, cosecha: { select: { siembraId: true } } } } },
      orderBy: [{ fecha: "asc" }, { numero: "asc" }],
    }),
    // FB-261: gastos del comprador
    prisma.liquidacionContrato.findMany({ where: { anulada: false }, include: { gastos: true, contrato: { select: { numero: true } } }, orderBy: { fecha: "asc" } }),
    prisma.campo.findMany({ where: { id: { in: campoIds } }, select: { id: true, nombre: true, superficieTotal: true, lotes: { where: { activo: true }, select: { superficie: true } } } }),
    // Gastos agrícolas de la campaña que no se repartieron (del todo) a las siembras: quedan a la vista
    prisma.gastoAgricola.findMany({ where: { anulado: false, OR: [{ ciclo }, { ciclo: null, campania: { OR: [{ ciclo }, { ciclo: null, nombre: { contains: ciclo } }] } }] }, include: { categoria: true, distribucion: true, campo: { select: { nombre: true } } } }),
    // FB-279: egresos de planta del cereal propio con flete a cargo de la empresa, en la campaña (por fecha)
    lim ? prisma.egresoPlanta.findMany({ where: { anulado: false, titular: { interno: true }, fecha: { gte: lim.ini, lt: lim.fin }, OR: [{ netoFlete: { gt: 0 } }, { otrosFlete: { gt: 0 } }] }, include: { producto: { select: { nombre: true } } }, orderBy: { fecha: "asc" } }) : Promise.resolve([]),
    // FB-267: labores de la campaña sin cultivo (todo el campo o un lote sin siembra elegida)
    prisma.labor.findMany({ where: { anulada: false, siembraId: null, OR: [{ campoId: { in: campoIds } }, { lote: { campoId: { in: campoIds } } }], campania: { OR: [{ ciclo }, { ciclo: null, nombre: { contains: ciclo } }] } }, include: { lote: { select: { nombre: true, campoId: true } }, tipoLabor: true, contratista: true, consumos: { include: { articulo: true } }, insumosManuales: true, cargasCombustible: { where: { activo: true } } } }),
    serviciosPorContrato(), // FB-424
    // FB-433: egresos propios de la campaña con servicios del comprador (la parte que todavía no se aplicó a un contrato)
    lim ? prisma.egresoPlanta.findMany({ where: { anulado: false, titular: { interno: true }, fecha: { gte: lim.ini, lt: lim.fin }, servicios: { some: {} } }, include: { servicios: true, aplicaciones: { select: { toneladas: true } }, producto: { select: { nombre: true } } }, orderBy: { fecha: "asc" } }) : Promise.resolve([]),
  ]);

  const infoDe = new Map<number, SiembraInfo>();
  for (const c of base.campos) for (const u of c.usos.filter((x) => x.tipo === "CULTIVO" && x.siembraId)) {
    const s = siembras.find((x) => x.id === u.siembraId);
    if (!s) continue;
    infoDe.set(s.id, {
      siembraId: s.id, campoId: c.campoId, campo: c.campo, loteId: u.loteId, lote: u.lote, cultivo: s.cultivo.nombre, ha: u.ha, haSembrada: d(s.superficieSembrada), haCosechada: s.hectareasCosechadas ? d(s.hectareasCosechadas) : null, estado: s.estado,
      cosechas: s.cosechas.map((k): CosechaInfo => {
        const a = asign.porCosecha.get(k.id);
        const origen = k.precioOrigen === "CONTRATO" || k.precioOrigen === "COTIZACION" ? k.precioOrigen : k.precioTn ? "MANUAL" : "SIN_PRECIO";
        return { id: k.id, fecha: k.fecha, tn: d(k.toneladas), ingreso: d(k.ingreso), precioTn: k.precioTn ? d(k.precioTn) : null, origen, detalle: k.precioDetalle, partes: origen === "MANUAL" ? [] : a?.partes ?? [], cot: a?.cot ?? null, cotFecha: a?.cotFecha ?? null };
      }),
    });
  }
  const tagDe = (siembraId: number): Imputacion => { const i = infoDe.get(siembraId)!; return { siembraId, loteId: i.loteId, lote: i.lote, cultivo: i.cultivo }; };
  /** La siembra de un lote en la campaña, si hay una sola (o la del cultivo indicado). */
  const siembraDeLote = (campoId: number, loteId: number | null, cultivo?: string | null) => {
    if (!loteId) return null;
    const xs = [...infoDe.values()].filter((i) => i.campoId === campoId && i.loteId === loteId);
    const c = cultivo ? xs.filter((i) => norm(cultivo).startsWith(norm(i.cultivo ?? "").slice(0, 4)) || norm(i.cultivo ?? "").startsWith(norm(cultivo).slice(0, 4))) : [];
    return (c.length === 1 ? c[0] : xs.length === 1 ? xs[0] : null)?.siembraId ?? null;
  };

  const haCampo = new Map(base.campos.map((c) => [c.campoId, c.usos.filter((u) => u.tipo === "CULTIVO").reduce((a, u) => a.add(u.ha), new Decimal(0))]));
  const haTotal = [...haCampo.values()].reduce((a, x) => a.add(x), new Decimal(0));
  const porCampo = new Map<number, ItemAgro[]>(base.campos.map((c) => [c.campoId, []]));
  const avisosDe = new Map<number, string[]>(base.campos.map((c) => [c.campoId, []]));
  const sinImputar: ItemAgro[] = [];

  // ── Gastos del comprador (FB-261): cada gasto se reparte entre las cosechas según las t que entregó cada una a ese contrato ──
  const tnPorContrato = new Map<number, { cosechaId: number; tn: Decimal }[]>();
  for (const [cid, a] of asign.porCosecha) for (const p of a.partes) if (p.contratoId) { const l = tnPorContrato.get(p.contratoId) ?? []; l.push({ cosechaId: cid, tn: p.tn }); tnPorContrato.set(p.contratoId, l); }
  const siembraDeCosecha = new Map(siembras.flatMap((s) => s.cosechas.map((k) => [k.id, s.id] as const)));
  const comercializacion = new Map<number, ItemAgro[]>(); // siembraId → items
  // Cada gasto del comprador (de una liquidación o, FB-424, servicio de una CTG en la parte aplicada al contrato)
  const gastosComp = [
    ...liquidaciones.flatMap((l) => l.gastos.map((g) => ({ linea: "comercializacion" as const, contratoId: l.contratoId, fecha: l.fecha, moneda: g.moneda, importe: d(g.importe), cotizacion: null as Decimal | null, nombre: `${nombreConceptoGasto(g.concepto)}${g.detalle ? ` (${g.detalle})` : ""} · liquidación ${l.numero ?? fmt(l.fecha)} del contrato ${l.contrato.numero}` }))),
    // FB-426: el factor de la liquidación (t × factor por t, en la moneda del precio)
    ...liquidaciones.filter((l) => l.factorTn && l.toneladas && d(l.factorTn).gt(0)).map((l) => ({ linea: "descuentoFactor" as const, contratoId: l.contratoId, fecha: l.fecha, moneda: l.monedaPrecio === "USD" ? "USD" : "ARS", importe: r2(d(l.toneladas).mul(d(l.factorTn))), cotizacion: l.monedaPrecio === "USD" && l.cotizacion ? d(l.cotizacion) : null, nombre: `Factor ${fmtN(d(l.factorTn))} por t × ${fmtN(d(l.toneladas))} t · liquidación ${l.numero ?? fmt(l.fecha)} del contrato ${l.contrato.numero}` })),
    // FB-443: la comisión del comprador (descuento comercial) de la liquidación: t × comisión por t
    ...liquidaciones.filter((l) => l.descComercialTn && l.toneladas && d(l.descComercialTn).gt(0)).map((l) => ({ linea: "comercializacion" as const, contratoId: l.contratoId, fecha: l.fecha, moneda: l.monedaPrecio === "USD" ? "USD" : "ARS", importe: r2(d(l.toneladas).mul(d(l.descComercialTn))), cotizacion: l.monedaPrecio === "USD" && l.cotizacion ? d(l.cotizacion) : null, nombre: `Comisión ${fmtN(d(l.descComercialTn))} por t × ${fmtN(d(l.toneladas))} t · liquidación ${l.numero ?? fmt(l.fecha)} del contrato ${l.contrato.numero}` })),
    // FB-446: la paritaria por t de la liquidación, si ninguna de sus CTG la tenía cargada (si no, ya cuenta en la CTG)
    ...liquidaciones.filter((l) => l.paritariaGasto && l.paritariaTn && l.toneladas && d(l.paritariaTn).gt(0)).map((l) => ({ linea: "comercializacion" as const, contratoId: l.contratoId, fecha: l.fecha, moneda: l.monedaPrecio === "USD" ? "USD" : "ARS", importe: r2(d(l.toneladas).mul(d(l.paritariaTn))), cotizacion: l.monedaPrecio === "USD" && l.cotizacion ? d(l.cotizacion) : null, nombre: `Paritaria ${fmtN(d(l.paritariaTn))} por t × ${fmtN(d(l.toneladas))} t · liquidación ${l.numero ?? fmt(l.fecha)} del contrato ${l.contrato.numero}` })),
    ...serviciosCtg.map((g) => ({ linea: "comercializacion" as const, contratoId: g.contratoId, fecha: g.fecha, moneda: g.moneda, importe: g.importe, cotizacion: g.cotizacion, nombre: `${nombreConceptoGasto(g.concepto)} · CTG ${g.ctg ?? `#${g.egresoId}`}${g.parte.lt(1) ? ` (${fmtN(g.parte.mul(100), 1)} % aplicado)` : ""} del contrato ${g.contrato}` })),
  ];
  for (const l of gastosComp) {
    const dol = l.cotizacion ?? tabla.al("DOLAR", l.fecha)?.valor ?? null; // el factor en US$, con el dólar de su liquidación
    const partes = tnPorContrato.get(l.contratoId) ?? [];
    {
      const g = l;
      const ars = g.moneda === "ARS" ? d(g.importe) : dol ? d(g.importe).mul(dol) : null;
      const nombre = l.nombre;
      const href = `/planta/contratos/${l.contratoId}`;
      if (ars === null) { if (!partes.length ? lim && l.fecha >= lim.ini && l.fecha < lim.fin : partes.some((p) => siembraDeCosecha.has(p.cosechaId))) sinImputar.push({ ...item(l.linea, new Decimal(0), l.fecha, `${nombre}: falta el dólar del ${fmt(l.fecha)} para pasarlo a pesos`, tabla, { href }) }); continue; }
      if (!partes.length) { if (lim && l.fecha >= lim.ini && l.fecha < lim.fin) sinImputar.push(item(l.linea, ars, l.fecha, `${nombre}: el contrato todavía no tiene cosechas asignadas`, tabla, { href })); continue; }
      for (const x of repartir(ars, partes.map((p) => ({ clave: p.cosechaId, peso: p.tn })))) {
        const sid = siembraDeCosecha.get(x.clave);
        if (!sid) continue; // cosecha de otra campaña: va en esa
        const tn = partes.filter((p) => p.cosechaId === x.clave).reduce((a, p) => a.add(p.tn), new Decimal(0));
        const its = comercializacion.get(sid) ?? []; its.push(item(l.linea, x.importe, l.fecha, nombre, tabla, { href, original: r2(ars), reparto: `${fmtN(tn)} t de esta cosecha (${fmtN(x.pct, 1)} % de lo entregado al contrato)` }));
        comercializacion.set(sid, its);
      }
    }
  }

  // ── Fletes (FB-262): camión propio a la tarifa del viaje (lo mismo que gana la flota como «Movimiento interno»), de tercero lo pagado al fletero ──
  const fletes = (v: (typeof viajes)[number]) => {
    const gastos = v.gastos.reduce((a, g) => a.add(d(g.importe)), new Decimal(0));
    return v.tipoTransporte === "CONTRATADO" ? d(v.fleteroImporte).add(gastos) : d(v.importe);
  };
  for (const v of viajes) {
    const importe = fletes(v);
    const ip = v.ingresoPlanta;
    const sidCosecha = [v.cosecha?.siembraId, ip?.cosecha?.siembraId].find((x) => x && infoDe.has(x)) ?? null;
    const sid = sidCosecha ?? (v.campoId ? siembraDeLote(v.campoId, v.loteId) : ip?.campoId ? siembraDeLote(ip.campoId, ip.loteId, ip.producto.nombre) : null);
    const campoId = sid ? infoDe.get(sid)!.campoId : v.campoId ?? ip?.campoId ?? null;
    if (!campoId || !porCampo.has(campoId)) continue;
    const tn = d(v.toneladasDestino ?? v.toneladas);
    const detalle = `Viaje ${String(v.numero).padStart(5, "0")} ${fmt(v.fecha)}${ip ? ` (ingreso a planta I-${String(ip.numero).padStart(5, "0")})` : ""} · ${v.origen.nombre} → ${v.destino.nombre}${tn.gt(0) ? ` · ${fmtN(tn)} t` : ""} · ${v.tipoTransporte === "CONTRATADO" ? "fletero (lo pagado)" : `camión ${v.camion?.patente ?? v.camion?.interno ?? "propio"} a la tarifa del viaje`}`;
    if (importe.isZero()) { avisosDe.get(campoId)!.push(`${detalle}: sin tarifa ni importe, el flete queda en $ 0`); continue; }
    porCampo.get(campoId)!.push(item("flete", importe, v.fecha, detalle, tabla, { href: `/viajes/${v.id}`, ...(sid ? tagDe(sid) : {}) }));
  }

  // FB-279: flete de los egresos de planta del cereal propio (lo que paga la empresa, neto sin IVA + otros): de la
  // campaña por fecha; se reparte entre las siembras de ese cereal por las toneladas cosechadas (o por ha si no hay)
  for (const eg of egresosPlanta) {
    const importe = d(eg.netoFlete).add(d(eg.otrosFlete));
    if (importe.lte(0)) continue;
    const destinos = siembras.filter((x) => infoDe.has(x.id) && x.cultivo.productoCargaId === eg.productoId).map((x) => infoDe.get(x.id)!);
    const tn = (x: SiembraInfo) => x.cosechas.reduce((a, k) => a.add(k.tn), new Decimal(0));
    const porTn = destinos.some((x) => tn(x).gt(0));
    const partes = repartir(importe, destinos.map((x) => ({ clave: x, peso: porTn ? tn(x) : x.haSembrada })));
    const detalle = `Flete egreso de planta E-${String(eg.numero).padStart(5, "0")} ${fmt(eg.fecha)} · ${eg.producto.nombre}${eg.transporte ? ` · ${eg.transporte}` : ""}`;
    const href = `/planta/egresos/${eg.id}`;
    if (!partes.length) { sinImputar.push(item("flete", importe, eg.fecha, `${detalle}: no hay siembras de ese cereal en la campaña`, tabla, { href })); continue; }
    const totalBase = destinos.reduce((a, x) => a.add(porTn ? tn(x) : x.haSembrada), new Decimal(0));
    for (const p of partes) porCampo.get(p.clave.campoId)?.push(item("flete", p.importe, eg.fecha, detalle, tabla, { href, ...tagDe(p.clave.siembraId), original: importe, reparto: `Por ${porTn ? "t cosechadas" : "ha sembradas"}: ${fmtN(porTn ? tn(p.clave) : p.clave.haSembrada)} de ${fmtN(totalBase)} (${p.pct.toDecimalPlaces(1).toString()} %)` }));
  }

  // FB-433: los servicios del comprador de la parte de cada CTG propia que todavía no se aplicó a un contrato (lo aplicado
  // entra por el contrato): se reparten entre las siembras de ese cereal como el flete del egreso
  for (const eg of egresosServicios) {
    const t = tnEgreso(eg), aplicado = eg.aplicaciones.reduce((a, x) => a.add(d(x.toneladas)), new Decimal(0));
    const resto = t.gt(0) ? Decimal.max(0, new Decimal(1).sub(aplicado.div(t))) : new Decimal(1);
    if (resto.lte(0)) continue;
    const destinos = siembras.filter((x) => infoDe.has(x.id) && x.cultivo.productoCargaId === eg.productoId).map((x) => infoDe.get(x.id)!);
    const tn = (x: SiembraInfo) => x.cosechas.reduce((a, k) => a.add(k.tn), new Decimal(0));
    const porTn = destinos.some((x) => tn(x).gt(0));
    const totalBase = destinos.reduce((a, x) => a.add(porTn ? tn(x) : x.haSembrada), new Decimal(0));
    const href = `/planta/egresos/${eg.id}`;
    for (const sv of eg.servicios) {
      const dol = sv.moneda === "ARS" ? new Decimal(1) : sv.cotizacion ? d(sv.cotizacion) : tabla.al("DOLAR", eg.fecha)?.valor ?? null;
      const detalle = `${nombreConceptoGasto(sv.concepto)} · CTG ${eg.ctg ?? `E-${String(eg.numero).padStart(5, "0")}`} ${fmt(eg.fecha)} · ${eg.producto.nombre}${resto.lt(1) ? ` (${fmtN(resto.mul(100), 1)} % sin aplicar a un contrato)` : " (sin aplicar a un contrato)"}`;
      if (dol === null) { sinImputar.push(item("comercializacion", new Decimal(0), eg.fecha, `${detalle}: falta el dólar del ${fmt(eg.fecha)} para pasarlo a pesos`, tabla, { href })); continue; }
      const importe = r2(d(sv.importe).mul(resto).mul(dol));
      if (importe.lte(0)) continue;
      const partes = repartir(importe, destinos.map((x) => ({ clave: x, peso: porTn ? tn(x) : x.haSembrada })));
      if (!partes.length) { sinImputar.push(item("comercializacion", importe, eg.fecha, `${detalle}: no hay siembras de ese cereal en la campaña`, tabla, { href })); continue; }
      for (const p of partes) porCampo.get(p.clave.campoId)?.push(item("comercializacion", p.importe, eg.fecha, detalle, tabla, { href, ...tagDe(p.clave.siembraId), original: importe, reparto: `Por ${porTn ? "t cosechadas" : "ha sembradas"}: ${fmtN(porTn ? tn(p.clave) : p.clave.haSembrada)} de ${fmtN(totalBase)} (${p.pct.toDecimalPlaces(1).toString()} %)` }));
    }
  }

  // FB-271: si el importe en dólares se guardó (dólar divisa de la fecha de compra), se usa ese
  const conUsd = (usd: { toString(): string } | null, it: ItemAgro): ItemAgro => (usd ? { ...it, usd: d(usd) } : it);
  type LaborCompleta = (typeof siembras)[number]["labores"][number];
  const itemsDeLabor = (l: LaborCompleta, nombre: string, tag: Partial<ItemAgro>, avisos: string[]): ItemAgro[] => {
    const res: ItemAgro[] = [];
    const hrefL = `/labores/${l.id}`;
    for (const m of l.consumos) res.push(item(lineaDeArticulo(m.articulo.categoria), d(m.costoTotal).abs(), l.fecha, `${m.articulo.nombre} (${l.tipoLabor.nombre} ${fmt(l.fecha)}, ${nombre})`, tabla, { href: hrefL, ...tag }));
    // FB-268: insumos cargados a mano en la labor (no salen del stock)
    for (const m of l.insumosManuales) res.push(conUsd(m.importeUsd, item(lineaDeArticulo(m.categoria), d(m.importe), l.fecha, `${m.descripcion}${m.cantidad ? ` · ${d(m.cantidad).toString()} ${m.unidad ?? ""}`.trimEnd() : ""} (${l.tipoLabor.nombre} ${fmt(l.fecha)}, ${nombre}; cargado a mano)`, tabla, { href: hrefL, ...tag })));
    for (const cc of l.cargasCombustible) res.push(item("combustible", d(cc.importe), cc.fecha, `${d(cc.litros).toString()} l (${l.tipoLabor.nombre} ${fmt(l.fecha)}, ${nombre})`, tabla, { href: hrefL, ...tag }));
    const linea = lineaDeLabor(l.tipoLabor.nombre) ?? (l.contratistaId ? "serviciosTerceros" : "otros");
    let servicio = d(l.costoServicio), detalle = `${l.tipoLabor.nombre} ${fmt(l.fecha)} · ${d(l.hectareas).toString()} ha${l.contratista ? ` · ${l.contratista.razonSocial}` : ""} (${nombre})`;
    if (servicio.isZero() && ["comFumigadores", "comFertilizadores", "comDrones", "movSuelo", "laborSiembra", "laborCosecha"].includes(linea)) {
      const p = precioHaVigente(tarifas, l.tipoLaborId, l.fecha);
      if (p) { servicio = d(l.hectareas).mul(p); detalle += ` · ${d(l.hectareas).toString()} ha × $ ${p.toString()} por ha`; }
      else if (["comFumigadores", "comFertilizadores", "comDrones"].includes(linea)) avisos.push(`${l.tipoLabor.nombre} del ${fmt(l.fecha)} (${nombre}) sin importe ni precio por ha cargado`);
    }
    // FB-270: cargada por valor/ha: el detalle y los dólares salen de lo cargado (dólar divisa de la fecha de compra)
    if (l.precioHa && l.costoServicioUsd) {
      detalle += ` · ${d(l.hectareas).toString()} ha × ${l.monedaPrecio === "USD" ? "US$" : "$"} ${d(l.precioHa).toString()}/ha (dólar divisa ${d(l.dolarPrecio).toString()})`;
      res.push({ ...item(linea, servicio, l.fecha, detalle, tabla, { href: hrefL, ...tag }), usd: d(l.costoServicioUsd) });
    } else if (!servicio.isZero()) res.push(item(linea, servicio, l.fecha, detalle, tabla, { href: hrefL, ...tag }));
    return res;
  };
  // FB-267: labores sin cultivo (de todo el campo o de un lote): se reparten por ha entre las siembras de esa campaña en
  // ese campo (o lote); si no hay ninguna, quedan en el campo
  for (const l of laboresSinSiembra) {
    const campoId = l.campoId ?? l.lote?.campoId ?? null;
    if (!campoId || !porCampo.has(campoId)) continue;
    const destinos = siembras.filter((x) => x.campaniaId === l.campaniaId && infoDe.get(x.id)?.campoId === campoId && (!l.loteId || x.loteId === l.loteId)).map((x) => infoDe.get(x.id)!);
    const nombre = l.lote ? `lote ${l.lote.nombre}` : "todo el campo";
    const its = itemsDeLabor(l as unknown as LaborCompleta, nombre, { siembraId: null, ...(l.loteId ? { loteId: l.loteId, lote: l.lote?.nombre ?? null } : {}) }, avisosDe.get(campoId)!);
    const haT = destinos.reduce((a, x) => a.add(x.haSembrada), new Decimal(0));
    for (const it of its) {
      const partes = repartir(it.ars, destinos.map((x) => ({ clave: x, peso: x.haSembrada })));
      if (!partes.length) { porCampo.get(campoId)!.push(it); continue; }
      for (const p of partes) porCampo.get(campoId)!.push({ ...it, ars: p.importe, usd: it.usd === null ? null : it.ars.isZero() ? new Decimal(0) : r2(it.usd.mul(p.importe).div(it.ars)), siembraId: p.clave.siembraId, loteId: p.clave.loteId, lote: p.clave.lote, cultivo: p.clave.cultivo, original: it.ars, reparto: `Labor de ${nombre}, por ha sembradas: ${p.clave.haSembrada.toString()} de ${haT.toString()} ha (${p.pct.toDecimalPlaces(1).toString()} %)` });
    }
  }

  for (const c of base.campos) {
    const items = porCampo.get(c.campoId)!;
    const avisos = avisosDe.get(c.campoId)!;
    for (const u of c.usos.filter((x) => x.tipo === "CULTIVO")) {
      const s = siembras.find((x) => x.id === u.siembraId);
      const nombre = `${u.etiqueta} · lote ${u.lote}`;
      if (!s) { items.push({ linea: "arrendamiento", ars: u.costo.ars, usd: u.costo.usd, fecha: null, detalle: `${nombre}: ${u.ha.toString()} ha`, loteId: u.loteId, lote: u.lote, cultivo: u.etiqueta, siembraId: null }); continue; }
      const tag = tagDe(s.id);
      const href = `/siembras/${s.id}`;
      for (const k of infoDe.get(s.id)!.cosechas) {
        // FB-385: el ingreso es el de las toneladas aplicadas a contratos (tn × precio del contrato); lo que no está en
        // ningún contrato no suma (queda avisado). Las cosechas con precio cargado a mano siguen con su precio.
        if (soloContratos && k.origen !== "MANUAL" && k.partes.length) {
          // FB-396: el ingreso son los kg APLICADOS de los egresos (los que figuran en el egreso) × el precio: el de la
          // liquidación si el contrato está liquidado; si no, el de sus fijaciones o el promedio ponderado de los contratos
          const aplic = k.partes.filter((p) => (p.aplicado || p.pendienteLiquidar) && p.precio !== null); // FB-397: también lo entregado sin liquidar, al ponderado
          const ingresoC = aplic.reduce((a, p) => a.add(r2(p.tn.mul(p.precio!))), new Decimal(0));
          const tnC = aplic.reduce((a, p) => a.add(p.tnAplicadas ?? p.tn), new Decimal(0));
          const sinC = Decimal.max(0, k.tn.sub(aplic.reduce((a, p) => a.add(p.tn), new Decimal(0))));
          const como = (o?: string) => (o === "LIQUIDACION" ? "liquidado" : o === "PONDERADO" ? "precio ponderado" : "precio del contrato");
          // Agrupado por contrato (o «sin liquidar») y precio por t aplicada
          const grupos = new Map<string, { ta: Decimal; texto: string; precio: Decimal }>();
          for (const p of aplic) {
            const ta = p.tnAplicadas ?? p.tn, precio = ta.gt(0) ? p.tn.mul(p.precio!).div(ta).toDecimalPlaces(2) : p.precio!;
            // FB-445: sin el detalle de cada contrato, solo el precio y de dónde sale
            const texto = `|${precio.toString()}|${p.pendienteLiquidar || p.origen === "PONDERADO" ? "precio ponderado de los contratos" : como(p.origen)}`;
            const g = grupos.get(texto) ?? { ta: new Decimal(0), texto, precio };
            g.ta = g.ta.add(ta); grupos.set(texto, g);
          }
          const det = [...grupos.values()].map((g) => { const [, , c] = g.texto.split("|"); return `${fmtN(g.ta)} t × $ ${fmtN(g.precio)} (${c})`; }).join(" + ");
          items.push(item("ingreso", ingresoC, k.fecha, `Cosecha ${fmt(k.fecha)} · ${fmtN(k.tn)} t cosechadas (${nombre})${det ? ` · aplicadas: ${det}` : " · sin egresos aplicados a contratos"}${sinC.gt(0) ? ` · ${fmtN(sinC)} t sin aplicar (no suman)` : ""}`, tabla, { href, ...tag, tn: tnC }));
          if (sinC.gt(0)) avisos.push(`Cosecha del ${fmt(k.fecha)} (${nombre}): ${fmtN(sinC)} t sin egresos aplicados a contratos (no suman al ingreso)`);
          continue;
        }
        const precio = k.precioTn ? ` × $ ${fmtN(k.precioTn)}` : "";
        // FB-445: de dónde sale el precio, sin el detalle de cada contrato (ej. «precio ponderado de los contratos»)
        const ORIGEN: Record<string, string> = { LIQUIDACION: "liquidado", ENTREGA: "precio del contrato", PONDERADO: "precio ponderado de los contratos" };
        const fuentes = [...new Set(k.partes.map((p) => (p.contratoId === null ? "cotización (sin contrato)" : p.origen ? ORIGEN[p.origen] ?? "precio del contrato" : p.fijo ? "precio del contrato" : "a fijar (cotización)")))];
        const faltaPrecio = /sin precio/.test(k.detalle ?? "") ? ` · ${k.detalle!.split(" · ").at(-1)}` : "";
        const como = k.origen === "MANUAL" ? "precio cargado a mano" : k.origen === "SIN_PRECIO" ? (k.detalle ?? "sin precio") : fuentes.length ? `${fuentes.join(" + ")}${faltaPrecio}` : (k.detalle ?? "");
        items.push(item("ingreso", k.ingreso, k.fecha, `Cosecha ${fmt(k.fecha)} · ${fmtN(k.tn)} t${precio} (${nombre})${como ? ` · ${como}` : ""}`, tabla, { href, ...tag, tn: k.origen === "SIN_PRECIO" && soloContratos ? new Decimal(0) : k.tn }));
        if (k.origen !== "SIN_PRECIO" && /sin precio/.test(k.detalle ?? "")) avisos.push(`Cosecha del ${fmt(k.fecha)} (${nombre}) valorizada en parte: ${k.detalle!.split(" · ").at(-1)}`); // FB-281
        if (k.origen === "SIN_PRECIO" && k.tn.gt(0)) avisos.push(`Cosecha del ${fmt(k.fecha)} (${nombre}) sin valorizar: ${k.detalle ?? "falta el precio"}`);
      }
      items.push({ linea: "arrendamiento", ars: u.costo.ars, usd: u.costo.usd, fecha: null, detalle: `${nombre}: ${u.ha.toString()} ha`, ...tag });
      for (const l of s.labores) items.push(...itemsDeLabor(l, nombre, tag, avisos));
      for (const g of s.distribuciones.filter((x) => deRs(x.gasto.razonSocialId)))
        items.push(conUsd(g.gasto.importeUsd && !d(g.gasto.importe).isZero() ? d(g.gasto.importeUsd).mul(d(g.importe)).div(d(g.gasto.importe)).toDecimalPlaces(2) : null, item(lineaDeCategoria(g.gasto.categoria.nombre), d(g.importe), g.gasto.fecha, `${g.gasto.categoria.nombre}: ${g.gasto.descripcion} (${nombre})`, tabla, { href: `/gastos-agricolas`, ...tag, ...(d(g.importe).eq(d(g.gasto.importe)) ? {} : { original: d(g.gasto.importe), reparto: `parte de esta siembra (${d(g.porcentaje).toDecimalPlaces(1).toString()} %)` }) })));
      for (const k of s.comisiones) items.push(item("comIngenieros", d(k.importe), k.fecha, `${k.beneficiario}: ${d(k.porcentaje).toString()} % sobre ${d(k.baseImporte).toDecimalPlaces(0).toString()} (${nombre})`, tabla, { href: `/comisiones-agricolas`, ...tag }));
      items.push(...(comercializacion.get(s.id) ?? []));
    }
    // Arrendamiento: lo que no se asignó a un cultivo (ha sin usar, sin la parte de la ganadería) también es costo agrícola
    const gan = separarGanaderia(c.reparto).ganaderia.costo;
    const agricola = { ars: c.costo.total.ars.sub(gan.ars), usd: c.costo.total.usd === null || gan.usd === null ? null : c.costo.total.usd.sub(gan.usd) };
    const asignado = items.filter((i) => i.linea === "arrendamiento");
    const resto = { ars: r2(agricola.ars.sub(asignado.reduce((a, i) => a.add(i.ars), new Decimal(0)))), usd: agricola.usd === null || asignado.some((i) => i.usd === null) ? null : r2(agricola.usd.sub(asignado.reduce((a, i) => a.add(i.usd!), new Decimal(0)))) };
    if (resto.ars.abs().gte(1)) items.push({ linea: "arrendamiento", ars: resto.ars, usd: resto.usd, fecha: null, detalle: `Ha sin usar del campo (${c.reparto.haSinUsar.toString()} ha, parte agrícola)`, siembraId: null });
    if (c.costo.error) avisos.push(`Arrendamiento: ${c.costo.error}`);
    for (const i of planta.filter((x) => x.campoId === c.campoId)) {
      const sid = siembraDeLote(c.campoId, i.loteId, i.producto.nombre);
      items.push(item("planta", d(i.netoServicios), i.fecha, `Ingreso a planta I-${String(i.numero).padStart(5, "0")} · ${i.producto.nombre}${i.lote ? ` · lote ${i.lote.nombre}` : ""}`, tabla, { href: `/planta/${i.id}`, ...(sid ? tagDe(sid) : {}) }));
    }
  }

  // ── Gastos (e ingresos) de la campaña: con campo, de ese campo; sin campo, según el criterio de cada uno (FB-262) ──
  const lotesSembrados = new Map(base.campos.map((c) => [c.campoId, new Set(c.usos.filter((u) => u.tipo === "CULTIVO").map((u) => u.loteId)).size]));
  const haTotales = new Map(camposDatos.map((c) => [c.id, c.superficieTotal ? d(c.superficieTotal) : c.lotes.reduce((a, l) => a.add(d(l.superficie)), new Decimal(0))]));
  const nombreCampo = new Map(base.campos.map((c) => [c.campoId, c.campo]));
  for (const g of gastosCiclo) {
    const linea = lineaDeRubro(g.rubro);
    const importe = d(g.importe);
    const base0 = { href: `/resultado-agricola?vista=config&ciclo=${encodeURIComponent(ciclo)}` };
    if (g.campoId) {
      if (porCampo.has(g.campoId)) porCampo.get(g.campoId)!.push(item(linea, importe, g.fecha, `${g.descripcion} (de este campo)`, tabla, { ...base0, siembraId: null }));
      else sinImputar.push(item(linea, importe, g.fecha, `${g.descripcion}: el campo ${g.campo?.nombre ?? ""} no tiene siembras ni arrendamiento en la campaña`, tabla, base0));
      continue;
    }
    const criterio = g.criterio in CRITERIOS_REPARTO ? g.criterio : "HA_SEMBRADAS";
    let pesos: { clave: number; peso: Decimal }[] = [];
    let unidad = (x: Decimal) => `${x.toString()} ha sembradas`;
    let totalTxt = `${haTotal.toString()} ha sembradas`;
    if (criterio === "HA_SEMBRADAS") pesos = base.campos.map((c) => ({ clave: c.campoId, peso: haCampo.get(c.campoId) ?? new Decimal(0) }));
    else if (criterio === "HA_TOTALES") { pesos = base.campos.map((c) => ({ clave: c.campoId, peso: haTotales.get(c.campoId) ?? new Decimal(0) })); unidad = (x) => `${x.toString()} ha totales`; totalTxt = `${pesos.reduce((a, p) => a.add(p.peso), new Decimal(0)).toString()} ha totales`; }
    else if (criterio === "LOTES") { pesos = base.campos.map((c) => ({ clave: c.campoId, peso: new Decimal(lotesSembrados.get(c.campoId) ?? 0) })); unidad = (x) => `${x.toString()} lote(s)`; totalTxt = `${pesos.reduce((a, p) => a.add(p.peso), new Decimal(0)).toString()} lotes sembrados`; }
    else if (criterio === "MANUAL") {
      const m = (g.repartoManual ?? {}) as Record<string, number>;
      let asignadoPct = new Decimal(0);
      for (const [k, pct] of Object.entries(m)) {
        const cid = Number(k), p = new Decimal(Number(pct) || 0);
        if (p.lte(0)) continue;
        asignadoPct = asignadoPct.add(p);
        const parte = r2(importe.mul(p).div(100));
        if (porCampo.has(cid)) porCampo.get(cid)!.push(item(linea, parte, g.fecha, `${g.descripcion}: ${p.toString()} % manual`, tabla, { ...base0, original: importe, reparto: `${p.toString()} % (criterio manual)`, siembraId: null }));
        else sinImputar.push(item(linea, parte, g.fecha, `${g.descripcion}: ${p.toString()} % para un campo sin actividad en la campaña`, tabla, { ...base0, original: importe }));
      }
      const resto = r2(importe.sub(Decimal.min(asignadoPct, 100).mul(importe).div(100)));
      if (asignadoPct.gt(100)) sinImputar.push(item(linea, new Decimal(0), g.fecha, `${g.descripcion}: los % manuales suman ${asignadoPct.toString()} % (más de 100)`, tabla, base0));
      if (resto.gt(0)) sinImputar.push(item(linea, resto, g.fecha, `${g.descripcion}: ${Decimal.max(new Decimal(100).sub(asignadoPct), 0).toString()} % sin asignar a ningún campo (criterio manual)`, tabla, { ...base0, original: importe }));
      continue;
    }
    if (criterio === "SIN_REPARTIR") { sinImputar.push(item(linea, importe, g.fecha, `${g.descripcion} (sin repartir)`, tabla, base0)); continue; }
    const partes = repartir(importe, pesos);
    if (!partes.length) { sinImputar.push(item(linea, importe, g.fecha, `${g.descripcion}: no hay con qué repartirlo (${CRITERIOS_REPARTO[criterio].toLowerCase()})`, tabla, base0)); continue; }
    for (const p of partes) {
      const peso = pesos.find((x) => x.clave === p.clave)!.peso;
      porCampo.get(p.clave)!.push(item(linea, p.importe, g.fecha, `${g.descripcion}: ${unidad(peso).replace(/ ha .*| lote.*/, "")} de ${totalTxt} (${p.pct.toDecimalPlaces(1).toString()} %)`, tabla, { ...base0, original: importe, reparto: `${CRITERIOS_REPARTO[criterio]}: ${unidad(peso)} de ${totalTxt}`, siembraId: null }));
    }
  }
  for (const g of gastosAgro.filter((x) => deRs(x.razonSocialId))) {
    const repartido = g.distribucion.reduce((a, x) => a.add(d(x.importe)), new Decimal(0));
    const falta = r2(d(g.importe).sub(repartido));
    if (falta.abs().lt(1)) continue;
    sinImputar.push(item(lineaDeCategoria(g.categoria.nombre), falta, g.fecha, `${g.categoria.nombre}: ${g.descripcion}${g.campo ? ` (${g.campo.nombre})` : ""} · ${repartido.isZero() ? "no está repartido a ninguna siembra" : `falta repartir ${fmtN(falta)} de ${fmtN(d(g.importe))}`}`, tabla, { href: "/gastos-agricolas" }));
  }

  const campos: EstadoCampo[] = base.campos.map((c) => {
    const lineas = armarLineas(porCampo.get(c.campoId)!);
    return { campoId: c.campoId, campo: nombreCampo.get(c.campoId)!, ha: haCampo.get(c.campoId) ?? new Decimal(0), lineas, ...totalesLineas(lineas), avisos: avisosDe.get(c.campoId)! };
  });
  const lineasSin = armarLineas(sinImputar);
  const totalLineas = Object.fromEntries(LINEAS_AGRO.map(([k]) => [k, sumaImportes([...campos.map((c) => c.lineas[k]), lineasSin[k]])])) as Record<LineaAgro, Importe>;
  return {
    ciclo, campos, siembras: [...infoDe.values()],
    sinImputar: { items: sinImputar.filter((i) => !i.ars.isZero() || /falta|suman/.test(i.detalle)), lineas: lineasSin, ...totalesLineas(lineasSin) },
    total: { lineas: totalLineas, ...totalesLineas(totalLineas), ha: haTotal },
    gastosCiclo,
  };
}
export type EstadoAgricola = Awaited<ReturnType<typeof estadoAgricola>>;

export function sumaImportes(xs: { ars: Decimal; usd: Decimal | null }[]): Importe {
  return { ars: r2(xs.reduce((a, x) => a.add(x.ars), new Decimal(0))), usd: xs.some((x) => x.usd === null) ? null : r2(xs.reduce((a, x) => a.add(x.usd!), new Decimal(0))) };
}
export function resta(a: Importe, b: Importe): Importe {
  return { ars: r2(a.ars.sub(b.ars)), usd: a.usd === null || b.usd === null ? null : r2(a.usd.sub(b.usd)) };
}
