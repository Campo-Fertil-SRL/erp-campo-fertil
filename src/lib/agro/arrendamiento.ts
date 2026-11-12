// Costo del campo por campaña y su reparto entre los lotes (FB-080).
// - Costo de la campaña = valor por ha del contrato × hectáreas del campo (en un campo propio, el valor estimado).
//   Lo pagado se valúa con las cotizaciones del día de cada pago; lo que falta pagar, con la última cotización.
// - El costo se reparte AUTOMÁTICAMENTE entre los usos de la campaña (cultivos y ganado) según las hectáreas que ocupa
//   cada uno: con 500 ha, 100 de sorgo y 300 de trigo, el sorgo lleva el 25 % del costo y el trigo el 75 %. Las
//   hectáreas sin usar se muestran aparte (cuánto costaron), pero su costo ya queda repartido entre los usos.
// - Si en una campaña un lote tiene varias cosechas (ej. trigo y después soja), ocupan la misma tierra: el lote cuenta
//   una sola vez y su parte del costo se reparte entre esas cosechas según sus hectáreas.
// - Campo mixto (FB-178): el contrato tiene una parte AGRÍCOLA y otra GANADERA, cada una con su forma, su valor y sus
//   hectáreas fijas. La parte agrícola se reparte solo entre los cultivos (sus ha sin usar, entre ellos) y la ganadera
//   va entera a la ganadería (que se lleva aparte). Los pagos se registran a una u otra parte.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { cargarTabla, dia, valuar, enMoneda, GRANOS, NOMBRE_GRANO, type TablaCotizaciones, type Grano } from "../cotizaciones";
import { limitesCiclo } from "./ocupacion";
import { cicloDe } from "./tableroSiembra";
import { resultadoDeSiembra } from "./resultados";

const d = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export interface Contrato { forma: "MONTO_HA" | "GRANO_HA" | "CARNE_HA"; moneda: "ARS" | "USD" | null; grano: Grano | null; valorHa: Decimal }
type CampoContrato = { arrendamientoForma: string | null; arrendamientoMoneda: string | null; arrendamientoGrano: string | null; arrendamientoValorHa: { toString(): string } | null };

/** Contrato del campo (o null si falta algún dato para poder calcular). */
export function contratoDe(c: CampoContrato): Contrato | null {
  if (!c.arrendamientoForma || c.arrendamientoValorHa === null) return null;
  const forma = c.arrendamientoForma as Contrato["forma"];
  if (forma === "MONTO_HA" && !["ARS", "USD"].includes(c.arrendamientoMoneda ?? "")) return null;
  if (forma === "GRANO_HA" && !GRANOS.includes(c.arrendamientoGrano as Grano)) return null;
  if (!["MONTO_HA", "GRANO_HA", "CARNE_HA"].includes(forma)) return null;
  return { forma, moneda: forma === "MONTO_HA" ? (c.arrendamientoMoneda as "ARS" | "USD") : null, grano: forma === "GRANO_HA" ? (c.arrendamientoGrano as Grano) : null, valorHa: d(c.arrendamientoValorHa) };
}

type CampoMixto = CampoContrato & { arrendamientoHa?: { toString(): string } | null; arrendamientoGanaderoForma?: string | null; arrendamientoGanaderoMoneda?: string | null; arrendamientoGanaderoGrano?: string | null; arrendamientoGanaderoValorHa?: { toString(): string } | null; arrendamientoGanaderoHa?: { toString(): string } | null };
export type ParteContrato = "AGRICOLA" | "GANADERO";

/** FB-178: parte ganadera del contrato de un campo mixto (null si el campo no la tiene o le falta algún dato). */
export function contratoGanaderoDe(c: CampoMixto): Contrato | null {
  if (!c.arrendamientoGanaderoForma) return null;
  return contratoDe({ arrendamientoForma: c.arrendamientoGanaderoForma, arrendamientoMoneda: c.arrendamientoGanaderoMoneda ?? null, arrendamientoGrano: c.arrendamientoGanaderoGrano ?? null, arrendamientoValorHa: c.arrendamientoGanaderoValorHa ?? null });
}
/** El campo tiene cargada (aunque sea en parte) una parte ganadera del contrato. */
export const esMixto = (c: CampoMixto) => !!(c.arrendamientoGanaderoForma || c.arrendamientoGanaderoValorHa != null || c.arrendamientoGanaderoHa != null);

/** Unidad de la cantidad del contrato: "USD", "$", "qq de soja", "kg de carne". */
export function unidadContrato(c: Pick<Contrato, "forma" | "moneda" | "grano">): string {
  if (c.forma === "MONTO_HA") return c.moneda === "USD" ? "USD" : "$";
  if (c.forma === "GRANO_HA") return `qq de ${c.grano ? NOMBRE_GRANO[c.grano].toLowerCase() : "grano"}`;
  return "kg de carne";
}
export function describirContrato(c: Contrato): string {
  const v = c.valorHa.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 4 });
  if (c.forma === "MONTO_HA") return `${c.moneda === "USD" ? "USD" : "$"} ${v} por ha`;
  return `${v} ${unidadContrato(c)} por ha`;
}

export interface Importe { ars: Decimal; usd: Decimal | null }
export interface CostoCampania {
  contrato: Contrato | null;
  estimado: boolean; // campo propio: valor estimado
  haBase: Decimal; // hectáreas del campo
  cantidad: Decimal; // unidades del contrato en la campaña (valor por ha × ha)
  pagado: { cantidad: Decimal; ars: Decimal; usd: Decimal; pagos: number };
  pendiente: { cantidad: Decimal; ars: Decimal; usd: Decimal; fecha: Date | null };
  total: Importe;
  error?: string;
  /** FB-178: campo mixto. Arriba queda la parte agrícola (contrato, ha, pagos) y `total` es la suma de las dos. */
  agricola?: CostoCampania;
  ganadero?: CostoCampania;
}

/** Fecha a la que se valúa lo pendiente: hoy, o el último día de la campaña si ya terminó. */
export function fechaValuacion(ciclo: string, hoy = new Date()): Date {
  const l = limitesCiclo(ciclo);
  const h = dia(hoy);
  return l && l.fin.getTime() - 86400000 < h.getTime() ? new Date(l.fin.getTime() - 86400000) : h;
}

type PagoValuado = { cantidad: { toString(): string }; importeArs: { toString(): string }; importeUsd: { toString(): string }; parte?: string | null };

export function costoCampania(
  campo: CampoMixto & { tenencia: string; superficieTotal: { toString(): string } | null },
  haLotes: Decimal, pagos: PagoValuado[],
  ciclo: string, tabla: TablaCotizaciones, hoy = new Date(),
): CostoCampania {
  if (!esMixto(campo)) return costoParte(contratoDe(campo), campo.superficieTotal !== null ? d(campo.superficieTotal) : haLotes, campo.tenencia, pagos, ciclo, tabla, hoy);
  // FB-178: campo mixto: cada parte con sus hectáreas y sus pagos
  const haG = campo.arrendamientoGanaderoHa != null ? d(campo.arrendamientoGanaderoHa) : null;
  const total0 = campo.superficieTotal !== null ? d(campo.superficieTotal) : haLotes;
  const haA = campo.arrendamientoHa != null ? d(campo.arrendamientoHa) : Decimal.max(total0.sub(haG ?? 0), 0);
  const a = costoParte(contratoDe(campo), haA, campo.tenencia, pagos.filter((p) => (p.parte ?? "AGRICOLA") !== "GANADERO"), ciclo, tabla, hoy);
  const g = costoParte(contratoGanaderoDe(campo), haG ?? new Decimal(0), campo.tenencia, pagos.filter((p) => p.parte === "GANADERO"), ciclo, tabla, hoy);
  if (!contratoGanaderoDe(campo)) g.error = "Falta completar la parte ganadera del arrendamiento (forma, valor por ha y, según la forma, la moneda o el grano)";
  else if (haG === null || haG.isZero()) g.error = "Falta cargar las hectáreas ganaderas del arrendamiento";
  const errores = [a.error && `Agrícola: ${a.error}`, g.error && `Ganadero: ${g.error}`].filter(Boolean).join(" · ");
  return {
    ...a, haBase: haA.add(haG ?? 0), agricola: a, ganadero: g,
    total: { ars: r2(a.total.ars.add(g.total.ars)), usd: a.total.usd === null || g.total.usd === null ? null : r2(a.total.usd.add(g.total.usd)) },
    ...(errores ? { error: errores } : { error: undefined }),
  };
}

function costoParte(contrato: Contrato | null, haBase: Decimal, tenencia: string, pagos: PagoValuado[], ciclo: string, tabla: TablaCotizaciones, hoy: Date): CostoCampania {
  const pagado = {
    cantidad: pagos.reduce((a, p) => a.add(d(p.cantidad)), new Decimal(0)),
    ars: pagos.reduce((a, p) => a.add(d(p.importeArs)), new Decimal(0)),
    usd: pagos.reduce((a, p) => a.add(d(p.importeUsd)), new Decimal(0)),
    pagos: pagos.length,
  };
  const vacio = { contrato, estimado: tenencia !== "ALQUILADO", haBase, pagado, pendiente: { cantidad: new Decimal(0), ars: new Decimal(0), usd: new Decimal(0), fecha: null }, cantidad: new Decimal(0) };
  if (!contrato) return { ...vacio, total: { ars: pagado.ars, usd: pagado.usd }, error: "Falta cargar el arrendamiento (o el valor estimado) en la ficha del campo" };
  const cantidad = contrato.valorHa.mul(haBase);
  const falta = Decimal.max(cantidad.sub(pagado.cantidad), 0);
  const fecha = fechaValuacion(ciclo, hoy);
  if (falta.isZero()) return { ...vacio, cantidad, pendiente: { ...vacio.pendiente, fecha }, total: { ars: r2(pagado.ars), usd: r2(pagado.usd) } };
  const v = valuar({ forma: contrato.forma, cantidad: falta, moneda: contrato.moneda, grano: contrato.grano }, fecha, tabla, false);
  if ("error" in v) return { ...vacio, cantidad, pendiente: { cantidad: falta, ars: new Decimal(0), usd: new Decimal(0), fecha }, total: { ars: pagado.ars, usd: pagado.usd }, error: v.error };
  return {
    ...vacio, cantidad,
    pendiente: { cantidad: falta, ars: v.importeArs, usd: v.importeUsd, fecha: v.fechaPrecio && v.fechaPrecio < v.fechaDolar ? v.fechaPrecio : v.fechaDolar },
    total: { ars: r2(pagado.ars.add(v.importeArs)), usd: r2(pagado.usd.add(v.importeUsd)) },
  };
}

export interface UsoLote { clave: string; tipo: "CULTIVO" | "GANADO"; siembraId: number | null; usoId: number | null; etiqueta: string; ha: Decimal }
export interface RepartoUso extends UsoLote { pct: Decimal; costo: Importe }
export interface RepartoLote { loteId: number; lote: string; superficie: Decimal | null; haFisicas: Decimal; pct: Decimal; costo: Importe; usos: RepartoUso[] }
export interface Reparto {
  haUsadas: Decimal; haSinUsar: Decimal; costoSinUso: Importe; costoHaUsada: Importe | null; lotes: RepartoLote[];
  /** FB-178: campo mixto. haSinUsar/costoSinUso son solo de la parte agrícola; la ganadera va entera a la ganadería. */
  mixto?: { ganadero: Importe; haGanaderas: Decimal };
}

/** Hectáreas que ocupa un lote en la campaña: si tiene superficie, lo usado sin pasarse de ella; si no, el uso mayor. */
export function haFisicas(superficie: Decimal | null, usos: Decimal[]): Decimal {
  if (!usos.length) return new Decimal(0);
  const suma = usos.reduce((a, x) => a.add(x), new Decimal(0));
  return superficie !== null && superficie.gt(0) ? Decimal.min(superficie, suma) : Decimal.max(...usos);
}

/** Reparte un importe en partes proporcionales cuya suma es exactamente el total (el redondeo va a la mayor). */
function repartir(total: Decimal, pesos: Decimal[]): Decimal[] {
  const suma = pesos.reduce((a, p) => a.add(p), new Decimal(0));
  if (suma.isZero()) return pesos.map(() => new Decimal(0));
  const partes = pesos.map((p) => r2(total.mul(p).div(suma)));
  const dif = r2(total).sub(partes.reduce((a, p) => a.add(p), new Decimal(0)));
  if (!dif.isZero()) { const i = pesos.reduce((m, p, k) => (p.gt(pesos[m]) ? k : m), 0); partes[i] = partes[i].add(dif); }
  return partes;
}

/** Reparto automático del costo del campo entre los lotes y sus usos según las hectáreas que ocupan. */
export function repartirCosto(total: Importe, haBase: Decimal, lotes: { loteId: number; lote: string; superficie: Decimal | null; usos: UsoLote[] }[]): Reparto {
  const conUso = lotes.map((l) => ({ ...l, haFisicas: haFisicas(l.superficie, l.usos.map((u) => u.ha)) }));
  const haUsadas = conUso.reduce((a, l) => a.add(l.haFisicas), new Decimal(0));
  const haSinUsar = Decimal.max(haBase.sub(haUsadas), 0);
  const ars = repartir(total.ars, conUso.map((l) => l.haFisicas));
  const usd = total.usd === null ? null : repartir(total.usd, conUso.map((l) => l.haFisicas));
  const partBase = haBase.gt(0) ? haSinUsar.div(haBase) : new Decimal(haUsadas.isZero() ? 1 : 0);
  return {
    haUsadas, haSinUsar,
    costoSinUso: { ars: r2(total.ars.mul(partBase)), usd: total.usd === null ? null : r2(total.usd.mul(partBase)) },
    costoHaUsada: haUsadas.gt(0) ? { ars: r2(total.ars.div(haUsadas)), usd: total.usd === null ? null : r2(total.usd.div(haUsadas)) } : null,
    lotes: conUso.filter((l) => l.usos.length).map((l) => {
      const i = conUso.indexOf(l);
      const pesos = l.usos.map((u) => u.ha);
      const uArs = repartir(ars[i], pesos), uUsd = usd ? repartir(usd[i], pesos) : null;
      const sumaUsos = pesos.reduce((a, p) => a.add(p), new Decimal(0));
      return {
        loteId: l.loteId, lote: l.lote, superficie: l.superficie, haFisicas: l.haFisicas,
        pct: haUsadas.gt(0) ? l.haFisicas.div(haUsadas).mul(100).toDecimalPlaces(2) : new Decimal(0),
        costo: { ars: ars[i], usd: usd ? usd[i] : null },
        usos: l.usos.map((u, k) => ({ ...u, pct: haUsadas.gt(0) && sumaUsos.gt(0) ? l.haFisicas.div(haUsadas).mul(u.ha).div(sumaUsos).mul(100).toDecimalPlaces(2) : new Decimal(0), costo: { ars: uArs[k], usd: uUsd ? uUsd[k] : null } })),
      };
    }),
  };
}

/** FB-178: la parte agrícola se reparte entre los cultivos y la ganadera entre los usos ganaderos (o queda entera
 *  como costo de la ganadería si en la campaña no hubo ganado cargado). */
export function repartoMixto(a: CostoCampania, g: CostoCampania, lotes: { loteId: number; lote: string; superficie: Decimal | null; usos: UsoLote[] }[]): Reparto {
  const soloDe = (tipo: UsoLote["tipo"]) => lotes.map((l) => ({ ...l, usos: l.usos.filter((u) => u.tipo === tipo) }));
  const ra = repartirCosto(a.total, a.haBase, soloDe("CULTIVO"));
  const rg = repartirCosto(g.total, g.haBase, soloDe("GANADO"));
  const porLote = new Map<number, RepartoLote>();
  for (const l of [...ra.lotes, ...rg.lotes]) {
    const x = porLote.get(l.loteId);
    if (!x) { porLote.set(l.loteId, { ...l, usos: [...l.usos] }); continue; }
    x.usos.push(...l.usos);
    x.haFisicas = x.superficie !== null && x.superficie.gt(0) ? Decimal.min(x.superficie, x.haFisicas.add(l.haFisicas)) : x.haFisicas.add(l.haFisicas);
    x.costo = { ars: x.costo.ars.add(l.costo.ars), usd: x.costo.usd === null || l.costo.usd === null ? null : x.costo.usd.add(l.costo.usd) };
  }
  const orden = lotes.map((l) => l.loteId);
  return {
    haUsadas: ra.haUsadas.add(rg.haUsadas), haSinUsar: ra.haSinUsar, costoSinUso: ra.costoSinUso, costoHaUsada: ra.costoHaUsada,
    lotes: [...porLote.values()].sort((x, y) => orden.indexOf(x.loteId) - orden.indexOf(y.loteId)),
    mixto: { ganadero: g.total, haGanaderas: g.haBase },
  };
}

// ───────────────────────── Con base de datos ─────────────────────────

/** Ciclos (campañas) con cultivos, ganado o pagos: para elegir en pantalla. */
export async function ciclosDisponibles(): Promise<string[]> {
  const [camps, pagos] = await Promise.all([
    prisma.campania.findMany({ select: { ciclo: true, nombre: true } }),
    prisma.pagoArrendamiento.findMany({ distinct: ["ciclo"], select: { ciclo: true } }),
  ]);
  return [...new Set([...camps.map(cicloDe), ...pagos.map((p) => p.ciclo)].filter((x): x is string => !!x && /^\d{4}\/\d{4}$/.test(x)))].sort().reverse();
}

const usoEnCiclo = (u: { desde: Date; hasta: Date | null }, ciclo: string) => {
  const l = limitesCiclo(ciclo);
  return !!l && u.desde < l.fin && (u.hasta === null || u.hasta > l.ini);
};

/** Costo y reparto de un campo en una campaña. */
export async function costoCampoEnCiclo(campoId: number, ciclo: string, tabla?: TablaCotizaciones, hoy = new Date()) {
  const t = tabla ?? (await cargarTabla());
  const campo = await prisma.campo.findUniqueOrThrow({
    where: { id: campoId },
    include: {
      lotes: {
        where: { activo: true }, orderBy: { nombre: "asc" },
        include: {
          siembras: { where: { activo: true }, include: { cultivo: true, campania: true } },
          usosGanaderos: { where: { activo: true } },
        },
      },
      pagosArrendamiento: { where: { ciclo, anulado: false }, orderBy: { fecha: "asc" } },
    },
  });
  return calcularCampo(campo, ciclo, t, hoy);
}

type CampoCompleto = Awaited<ReturnType<typeof cargarCampos>>[number];
async function cargarCampos(ciclo: string, campoId?: number) {
  return prisma.campo.findMany({
    where: { activo: true, ...(campoId ? { id: campoId } : {}) },
    orderBy: { nombre: "asc" },
    include: {
      lotes: {
        where: { activo: true }, orderBy: { nombre: "asc" },
        include: { siembras: { where: { activo: true }, include: { cultivo: true, campania: true } }, usosGanaderos: { where: { activo: true } } },
      },
      pagosArrendamiento: { where: { ciclo, anulado: false }, orderBy: { fecha: "asc" } },
    },
  });
}

function calcularCampo(campo: CampoCompleto, ciclo: string, tabla: TablaCotizaciones, hoy: Date) {
  const haLotes = campo.lotes.reduce((a, l) => a.add(d(l.superficie)), new Decimal(0));
  const costo = costoCampania(campo, haLotes, campo.pagosArrendamiento, ciclo, tabla, hoy);
  const lotes = campo.lotes.map((l) => ({
    loteId: l.id, lote: l.nombre, superficie: l.superficie === null ? null : d(l.superficie),
    usos: [
      ...l.siembras.filter((s) => cicloDe(s.campania) === ciclo).map((s): UsoLote => ({ clave: `s${s.id}`, tipo: "CULTIVO", siembraId: s.id, usoId: null, etiqueta: s.cultivo.nombre, ha: d(s.superficieSembrada) })),
      ...l.usosGanaderos.filter((u) => usoEnCiclo(u, ciclo)).map((u): UsoLote => ({ clave: `g${u.id}`, tipo: "GANADO", siembraId: null, usoId: u.id, etiqueta: "Ganadería", ha: d(u.hectareas) })),
    ].filter((u) => u.ha.gt(0)),
  }));
  const reparto = costo.agricola && costo.ganadero ? repartoMixto(costo.agricola, costo.ganadero, lotes) : repartirCosto(costo.total, costo.haBase, lotes);
  return { campo, costo, reparto };
}

export interface ResultadoUso extends RepartoUso {
  campoId: number; campo: string; loteId: number; lote: string;
  ingreso: Importe; costoProduccion: Importe; costoTotal: Importe; margen: Importe; cosechado: boolean;
}

/** Suma de importes en pesos convertidos uno a uno a dólares con el dólar de su fecha (null si falta alguna cotización). */
function sumaUsd(items: { ars: Decimal; fecha: Date }[], tabla: TablaCotizaciones): Decimal | null {
  let total = new Decimal(0);
  for (const i of items) {
    if (i.ars.isZero()) continue;
    const u = enMoneda(i.ars, i.fecha, "USD", tabla);
    if (u === null) return null;
    total = total.add(u);
  }
  return r2(total);
}

/** Ingreso y costo de producción de una siembra en pesos y en dólares (cada movimiento con el dólar de su fecha). */
async function resultadoSiembraMonedas(siembraId: number, tabla: TablaCotizaciones, cache: Map<string, Decimal>) {
  const r = await resultadoDeSiembra(siembraId, cache);
  const s = r.siembra;
  const ingresos = s.cosechas.map((c) => ({ ars: d(c.ingreso), fecha: c.fecha }));
  const costos: { ars: Decimal; fecha: Date }[] = [
    ...s.labores.map((l) => ({ ars: d(l.costoInsumos).add(d(l.costoServicio)).add(l.cargasCombustible.reduce((a, c) => a.add(d(c.importe)), new Decimal(0))), fecha: l.fecha })),
    ...s.distribuciones.map((g) => ({ ars: d(g.importe), fecha: g.gasto.fecha })),
    ...r.detalle.viajes.map((v) => ({ ars: d(v.costo), fecha: v.fecha })),
  ];
  // Maquinaria propia: se calcula por campaña; se convierte con el dólar de la última labor (o de hoy)
  if (r.resultado.maquinaria.gt(0)) costos.push({ ars: r.resultado.maquinaria, fecha: s.labores.at(-1)?.fecha ?? new Date() });
  return {
    ingreso: { ars: r.resultado.ingreso, usd: sumaUsd(ingresos, tabla) },
    costo: { ars: r.resultado.costoTotal, usd: sumaUsd(costos, tabla) },
    cosechado: s.cosechas.length > 0,
  };
}

const suma = (a: Importe, b: Importe): Importe => ({ ars: r2(a.ars.add(b.ars)), usd: a.usd === null || b.usd === null ? null : r2(a.usd.add(b.usd)) });
const resta = (a: Importe, b: Importe): Importe => ({ ars: r2(a.ars.sub(b.ars)), usd: a.usd === null || b.usd === null ? null : r2(a.usd.sub(b.usd)) });
const cero: Importe = { ars: new Decimal(0), usd: new Decimal(0) };

/** Costos de todos los campos en una campaña, con el resultado de cada uso de lote (cultivo o ganado). */
export async function costosCampania(ciclo: string, opciones: { campoId?: number; hoy?: Date } = {}) {
  const hoy = opciones.hoy ?? new Date();
  const [tabla, campos] = await Promise.all([cargarTabla(), cargarCampos(ciclo, opciones.campoId)]);
  const cache = new Map<string, Decimal>();
  const res = [];
  for (const campo of campos) {
    const { costo, reparto } = calcularCampo(campo, ciclo, tabla, hoy);
    if (!reparto.lotes.length && costo.total.ars.isZero() && !costo.contrato) continue; // campo sin nada en esta campaña
    const usos: ResultadoUso[] = [];
    for (const l of reparto.lotes) {
      for (const u of l.usos) {
        const prod = u.siembraId ? await resultadoSiembraMonedas(u.siembraId, tabla, cache) : { ingreso: cero, costo: cero, cosechado: false };
        const costoTotal = suma(prod.costo, u.costo);
        usos.push({ ...u, campoId: campo.id, campo: campo.nombre, loteId: l.loteId, lote: l.lote, ingreso: prod.ingreso, costoProduccion: prod.costo, costoTotal, margen: resta(prod.ingreso, costoTotal), cosechado: prod.cosechado });
      }
    }
    res.push({ campoId: campo.id, campo: campo.nombre, tenencia: campo.tenencia, costo, reparto, usos });
  }
  return { ciclo, campos: res, faltaDolar: res.some((c) => c.costo.total.usd === null || c.usos.some((u) => u.margen.usd === null)) };
}

// ───────────────────────── Pagos del arrendamiento ─────────────────────────

export async function registrarPagoArrendamiento(
  datos: { campoId: number; ciclo: string; fecha: string; cantidad: string; observaciones?: string | null; parte?: string | null }, usuarioId: number,
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  if (!/^\d{4}\/\d{4}$/.test(datos.ciclo)) return { ok: false, error: "Elegí la campaña (ej. 2026/2027)" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha)) return { ok: false, error: "Fecha inválida" };
  const cantidad = new Decimal(datos.cantidad || "0");
  if (!cantidad.gt(0)) return { ok: false, error: "La cantidad tiene que ser mayor a cero" };
  const fecha = dia(datos.fecha);
  if (fecha.getTime() > dia(new Date()).getTime()) return { ok: false, error: "La fecha no puede ser futura" };
  const tabla = await cargarTabla();
  return prisma.$transaction(async (tx) => {
    const campo = await tx.campo.findUnique({ where: { id: datos.campoId } });
    if (!campo) return { ok: false as const, error: "Campo inexistente" };
    if (campo.tenencia !== "ALQUILADO") return { ok: false as const, error: "El campo es propio: no tiene pagos de arrendamiento (su valor es estimado)" };
    const parte: ParteContrato = datos.parte === "GANADERO" ? "GANADERO" : "AGRICOLA";
    if (parte === "GANADERO" && !esMixto(campo)) return { ok: false as const, error: "El campo no tiene parte ganadera en el arrendamiento" };
    const c = parte === "GANADERO" ? contratoGanaderoDe(campo) : contratoDe(campo);
    if (!c) return { ok: false as const, error: `Primero cargá la forma y el valor del arrendamiento${parte === "GANADERO" ? " ganadero" : ""} en la ficha del campo` };
    const v = valuar({ forma: c.forma, cantidad, moneda: c.moneda, grano: c.grano }, fecha, tabla, true);
    if ("error" in v) return { ok: false as const, error: v.error };
    const p = await tx.pagoArrendamiento.create({
      data: {
        campoId: campo.id, ciclo: datos.ciclo, fecha, parte, forma: c.forma, cantidad: cantidad.toString(), moneda: c.moneda, grano: c.grano,
        precioUnitario: v.precioUnitario?.toString() ?? null, cotizacionDolar: v.cotizacionDolar.toString(), importeArs: v.importeArs.toString(), importeUsd: v.importeUsd.toString(),
        observaciones: datos.observaciones?.trim() || null, usuarioId,
      },
    });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "campos", registroId: campo.id, despues: { pagoArrendamiento: p } }, tx);
    return { ok: true as const, id: p.id };
  });
}

export async function anularPagoArrendamiento(id: number, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const p = await tx.pagoArrendamiento.findUnique({ where: { id } });
    if (!p) return { ok: false as const, error: "Pago inexistente" };
    if (p.anulado) return { ok: false as const, error: "El pago ya estaba anulado" };
    await tx.pagoArrendamiento.update({ where: { id }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "campos", registroId: p.campoId, antes: { pagoArrendamiento: p }, despues: { anulado: true } }, tx);
    return { ok: true as const };
  });
}

/**
 * Agricultura y ganadería por separado (FB-080, pedido de la usuaria): la ganadería se lleva aparte. Su parte del costo
 * del campo (según las hectáreas que usa, incluida su parte de las ha sin usar) NO se suma al costo agrícola.
 */
export function separarGanaderia(reparto: Reparto) {
  const z = (): Importe => ({ ars: new Decimal(0), usd: new Decimal(0) });
  const sumar = (a: Importe, b: Importe): Importe => ({ ars: a.ars.add(b.ars), usd: a.usd === null || b.usd === null ? null : a.usd.add(b.usd) });
  const res = { agricola: { costo: z(), ha: new Decimal(0) }, ganaderia: { costo: z(), ha: new Decimal(0) } };
  for (const l of reparto.lotes) {
    const sumaUsos = l.usos.reduce((a, u) => a.add(u.ha), new Decimal(0));
    for (const u of l.usos) {
      const g = u.tipo === "GANADO" ? res.ganaderia : res.agricola;
      g.costo = sumar(g.costo, u.costo);
      // Hectáreas físicas del lote que corresponden a este uso
      if (sumaUsos.gt(0)) g.ha = g.ha.add(l.haFisicas.mul(u.ha).div(sumaUsos));
    }
  }
  // FB-178: campo mixto: la ganadería lleva la parte ganadera entera del contrato (con o sin ganado cargado)
  if (reparto.mixto) { res.ganaderia.costo = reparto.mixto.ganadero; res.ganaderia.ha = Decimal.max(res.ganaderia.ha, reparto.mixto.haGanaderas); }
  res.agricola.ha = res.agricola.ha.toDecimalPlaces(2);
  res.ganaderia.ha = res.ganaderia.ha.toDecimalPlaces(2);
  return res;
}

/**
 * Ganadería (FB-078): lotes con ganado en la campaña y la parte del costo del campo que les corresponde (la que se
 * saca del costo agrícola). Sin calcular resultados de cultivos: solo campos, usos y reparto.
 */
export async function ganaderiaCampania(ciclo: string, hoy = new Date()) {
  const [tabla, campos] = await Promise.all([cargarTabla(), cargarCampos(ciclo)]);
  const filas: { campoId: number; campo: string; loteId: number; lote: string; usoId: number; ha: Decimal; desde: Date; hasta: Date | null; observaciones: string | null; pct: Decimal; costo: Importe }[] = [];
  for (const campo of campos) {
    const { reparto } = calcularCampo(campo, ciclo, tabla, hoy);
    for (const l of reparto.lotes) for (const u of l.usos.filter((x) => x.tipo === "GANADO")) {
      const uso = campo.lotes.find((x) => x.id === l.loteId)?.usosGanaderos.find((x) => x.id === u.usoId);
      filas.push({ campoId: campo.id, campo: campo.nombre, loteId: l.loteId, lote: l.lote, usoId: u.usoId!, ha: u.ha, desde: uso?.desde ?? new Date(0), hasta: uso?.hasta ?? null, observaciones: uso?.observaciones ?? null, pct: u.pct, costo: u.costo });
    }
  }
  const total = filas.reduce((a, f) => ({ ars: a.ars.add(f.costo.ars), usd: a.usd === null || f.costo.usd === null ? null : a.usd.add(f.costo.usd) }), { ars: new Decimal(0), usd: new Decimal(0) as Decimal | null });
  return { ciclo, filas, total, ha: filas.reduce((a, f) => a.add(f.ha), new Decimal(0)) };
}
