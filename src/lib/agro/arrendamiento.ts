// Costo del campo por campaña y su reparto entre los lotes (FB-080).
// - Costo de la campaña = valor por ha del contrato × hectáreas del campo (en un campo propio, el valor estimado).
//   Lo pagado se valúa con las cotizaciones del día de cada pago; lo que falta pagar, con la última cotización.
// - El costo se reparte AUTOMÁTICAMENTE entre los usos de la campaña (cultivos y ganado) según las hectáreas que ocupa
//   cada uno: con 500 ha, 100 de sorgo y 300 de trigo, el sorgo lleva el 25 % del costo y el trigo el 75 %. Las
//   hectáreas sin usar se muestran aparte (cuánto costaron), pero su costo ya queda repartido entre los usos.
// - Si en una campaña un lote tiene varias cosechas (ej. trigo y después soja), ocupan la misma tierra: el lote cuenta
//   una sola vez y su parte del costo se reparte entre esas cosechas según sus hectáreas.
// - Contratos (FB-178): un campo puede tener varios contratos, cada uno con su arrendador, sus hectáreas, su forma y
//   su razón social (FB-179), y un uso: «campo entero» (se reparte entre todos los usos, como siempre), «agricultura»
//   (solo entre los cultivos) o «ganadería» (va a la ganadería, que se lleva aparte). Cada pago es de un contrato.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { cargarTabla, dia, valuar, enMoneda, granoDe, GRANOS, NOMBRE_GRANO, tipoPrecioManual, type TablaCotizaciones, type Grano } from "../cotizaciones";
import { limitesCiclo } from "./ocupacion";
import { cicloDe } from "./tableroSiembra";
import { resultadoDeSiembra } from "./resultados";
import { razonesSociales, rsEfectiva } from "../razonesSociales";

const d = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export interface Contrato { forma: "MONTO_HA" | "GRANO_HA" | "CARNE_HA" | "PCT_COSECHA"; moneda: "ARS" | "USD" | null; grano: Grano | null; valorHa: Decimal }
type ContratoDatos = { forma: string | null; moneda: string | null; grano: string | null; valorHa: { toString(): string } | null };

/** Datos de valuación de un contrato (o null si falta algún dato para poder calcular). */
export function contratoDe(c: ContratoDatos): Contrato | null {
  if (!c.forma || c.valorHa === null) return null;
  const forma = c.forma as Contrato["forma"];
  if (forma === "MONTO_HA" && !["ARS", "USD"].includes(c.moneda ?? "")) return null;
  if (forma === "GRANO_HA" && !GRANOS.includes(c.grano as Grano)) return null;
  if (!["MONTO_HA", "GRANO_HA", "CARNE_HA", "PCT_COSECHA"].includes(forma)) return null;
  return { forma, moneda: forma === "MONTO_HA" ? (c.moneda as "ARS" | "USD") : null, grano: forma === "GRANO_HA" ? (c.grano as Grano) : null, valorHa: d(c.valorHa) };
}

export type UsoContrato = "TODOS" | "AGRICOLA" | "GANADERO";
export const USOS_CONTRATO: Record<UsoContrato, string> = { TODOS: "Campo entero (cualquier uso)", AGRICOLA: "Agricultura", GANADERO: "Ganadería" };

/** Unidad de la cantidad del contrato: "USD", "$", "qq de soja", "kg de carne". */
export function unidadContrato(c: Pick<Contrato, "forma" | "moneda" | "grano">): string {
  if (c.forma === "MONTO_HA") return c.moneda === "USD" ? "USD" : "$";
  if (c.forma === "GRANO_HA") return `qq de ${c.grano ? NOMBRE_GRANO[c.grano].toLowerCase() : "grano"}`;
  if (c.forma === "PCT_COSECHA") return "$"; // FB-219: se paga en pesos
  return "kg de carne";
}
export function describirContrato(c: Contrato): string {
  const v = c.valorHa.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 4 });
  if (c.forma === "MONTO_HA") return `${c.moneda === "USD" ? "USD" : "$"} ${v} por ha`;
  if (c.forma === "PCT_COSECHA") return `${v} % de la cosecha`;
  return `${v} ${unidadContrato(c)} por ha`;
}

export interface Importe { ars: Decimal; usd: Decimal | null }
export interface CostoContrato {
  contrato: Contrato | null;
  estimado: boolean; // campo propio: valor estimado
  haBase: Decimal; // hectáreas del contrato
  cantidad: Decimal; // unidades del contrato en la campaña (valor por ha × ha)
  pagado: { cantidad: Decimal; ars: Decimal; usd: Decimal; pagos: number };
  pendiente: { cantidad: Decimal; ars: Decimal; usd: Decimal; fecha: Date | null };
  total: Importe;
  error?: string;
  /** FB-219: aclaración (ej. «% de cosecha»: todavía sin cosecha) */
  nota?: string;
}
export interface ContratoCampo { id: number; uso: UsoContrato; razonSocialId: number | null; arrendador: string | null; referencia: string | null; costo: CostoContrato }
/** Costo del campo en la campaña: la suma de sus contratos. */
export interface CostoCampania { contratos: ContratoCampo[]; estimado: boolean; haBase: Decimal; total: Importe; error?: string }

/** Fecha a la que se valúa lo pendiente: hoy, o el último día de la campaña si ya terminó. */
export function fechaValuacion(ciclo: string, hoy = new Date()): Date {
  const l = limitesCiclo(ciclo);
  const h = dia(hoy);
  return l && l.fin.getTime() - 86400000 < h.getTime() ? new Date(l.fin.getTime() - 86400000) : h;
}

type PagoValuado = { cantidad: { toString(): string }; importeArs: { toString(): string }; importeUsd: { toString(): string }; contratoId?: number | null };
export type FilaContrato = ContratoDatos & { id: number; uso: string; razonSocialId: number | null; arrendador: string | null; referencia: string | null; hectareas: { toString(): string } | null };

/**
 * FB-219: producción del campo en la campaña, por cultivo, para los contratos a «% de cosecha»: toneladas cosechadas,
 * hectáreas sembradas, grano (para la pizarra) y el precio por tonelada cargado en las cosechas (si lo tienen).
 */
export interface ProduccionCultivo { cultivo: string; grano: Grano | null; tn: Decimal; ha: Decimal; precioTn: Decimal | null; productoId?: number | null }

export { granoDe } from "../cotizaciones";

/**
 * FB-219: costo de un contrato a «% de cosecha» = rendimiento del campo (t/ha de cada cultivo) × ha contratadas × %
 * acordado × precio del cereal. Con varios cultivos, cada uno pesa según sus hectáreas sembradas. El precio es el
 * cargado en la cosecha; si no tiene, la pizarra del grano a la fecha de valuación.
 */
export function costoPctCosecha(pct: Decimal, haBase: Decimal, produccion: ProduccionCultivo[], fecha: Date, tabla: TablaCotizaciones): { ars: Decimal; tn: Decimal; error?: string; nota?: string } {
  const conCosecha = produccion.filter((p) => p.tn.gt(0) && p.ha.gt(0));
  if (!conCosecha.length) return { ars: new Decimal(0), tn: new Decimal(0), nota: "Todavía sin cosecha: el costo se calcula con lo cosechado" };
  const haTotal = conCosecha.reduce((a, p) => a.add(p.ha), new Decimal(0));
  let ars = new Decimal(0), tn = new Decimal(0);
  for (const p of conCosecha) {
    // rendimiento × ha del contrato que le tocan a este cultivo × %
    const t = p.tn.div(p.ha).mul(haBase).mul(p.ha.div(haTotal)).mul(pct).div(100);
    let precio = p.precioTn;
    // FB-231: sin precio en la cosecha ni pizarra, el precio manual del cereal cargado en Cotizaciones
    if (!precio && !p.grano && p.productoId) precio = tabla.al(tipoPrecioManual(p.productoId), fecha)?.valor ?? null;
    if (!precio) {
      if (!p.grano) return { ars, tn, error: `Falta el precio de ${p.cultivo}: cargalo en Cotizaciones (precio manual) o en la cosecha` };
      const v = valuar({ forma: "GRANO_HA", cantidad: 10, grano: p.grano }, fecha, tabla, false); // 10 qq = 1 t
      if ("error" in v) return { ars, tn, error: v.error };
      precio = v.importeArs;
    }
    tn = tn.add(t); ars = ars.add(t.mul(precio));
  }
  return { ars: r2(ars), tn: tn.toDecimalPlaces(3) };
}

/** Costo del campo en la campaña: cada contrato con sus ha (vacío: todo el campo) y sus pagos. */
export function costoCampania(
  campo: { tenencia: string; superficieTotal: { toString(): string } | null },
  contratos: FilaContrato[], haLotes: Decimal, pagos: PagoValuado[],
  ciclo: string, tabla: TablaCotizaciones, hoy = new Date(), produccion: ProduccionCultivo[] = [],
): CostoCampania {
  const haCampo = campo.superficieTotal !== null ? d(campo.superficieTotal) : haLotes;
  const lista: ContratoCampo[] = contratos.map((k) => {
    const c = contratoDe(k);
    const costo = costoContrato(c, k.hectareas !== null ? d(k.hectareas) : haCampo, campo.tenencia, pagos.filter((p) => p.contratoId === k.id), ciclo, tabla, hoy, produccion);
    if (!c) costo.error = "Contrato incompleto: falta la forma, el valor por ha o, según la forma, la moneda o el grano";
    return { id: k.id, uso: (["AGRICOLA", "GANADERO"].includes(k.uso) ? k.uso : "TODOS") as UsoContrato, razonSocialId: k.razonSocialId, arrendador: k.arrendador, referencia: k.referencia, costo };
  });
  const total = lista.reduce<Importe>((a, k) => ({ ars: r2(a.ars.add(k.costo.total.ars)), usd: a.usd === null || k.costo.total.usd === null ? null : r2(a.usd.add(k.costo.total.usd)) }), { ars: new Decimal(0), usd: new Decimal(0) });
  const errores = lista.filter((k) => k.costo.error).map((k) => `${lista.length > 1 ? `${k.arrendador || USOS_CONTRATO[k.uso]}: ` : ""}${k.costo.error}`);
  return {
    contratos: lista, estimado: campo.tenencia !== "ALQUILADO", haBase: lista.length ? lista.reduce((a, k) => a.add(k.costo.haBase), new Decimal(0)) : haCampo, total,
    ...(lista.length ? (errores.length ? { error: errores.join(" · ") } : {}) : { error: "Falta cargar el arrendamiento (o el valor estimado) en la ficha del campo" }),
  };
}

/** Costo de un contrato en la campaña. Lo pagado se valúa al día de cada pago; lo que falta, a la última cotización. */
export function costoContrato(contrato: Contrato | null, haBase: Decimal, tenencia: string, pagos: PagoValuado[], ciclo: string, tabla: TablaCotizaciones, hoy = new Date(), produccion: ProduccionCultivo[] = []): CostoContrato {
  const pagado = {
    cantidad: pagos.reduce((a, p) => a.add(d(p.cantidad)), new Decimal(0)),
    ars: pagos.reduce((a, p) => a.add(d(p.importeArs)), new Decimal(0)),
    usd: pagos.reduce((a, p) => a.add(d(p.importeUsd)), new Decimal(0)),
    pagos: pagos.length,
  };
  const vacio = { contrato, estimado: tenencia !== "ALQUILADO", haBase, pagado, pendiente: { cantidad: new Decimal(0), ars: new Decimal(0), usd: new Decimal(0), fecha: null }, cantidad: new Decimal(0) };
  if (!contrato) return { ...vacio, total: { ars: pagado.ars, usd: pagado.usd } };
  if (contrato.forma === "PCT_COSECHA") {
    // FB-219: el costo sale de la cosecha; lo pagado (en pesos) se descuenta de ese total
    const fecha = fechaValuacion(ciclo, hoy);
    const k = costoPctCosecha(contrato.valorHa, haBase, produccion, fecha, tabla);
    if (k.error) return { ...vacio, total: { ars: pagado.ars, usd: pagado.usd }, error: k.error };
    const falta = Decimal.max(k.ars.sub(pagado.ars), 0);
    const usdFalta = falta.isZero() ? new Decimal(0) : enMoneda(falta, fecha, "USD", tabla);
    return {
      ...vacio, cantidad: k.ars, ...(k.nota ? { nota: k.nota } : {}),
      pendiente: { cantidad: falta, ars: falta, usd: usdFalta ?? new Decimal(0), fecha },
      total: { ars: r2(pagado.ars.add(falta)), usd: usdFalta === null ? null : r2(pagado.usd.add(usdFalta)) },
    };
  }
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
export interface RepartoUso extends UsoLote { pct: Decimal; costo: Importe; grupo?: UsoContrato }
export interface RepartoLote { loteId: number; lote: string; superficie: Decimal | null; haFisicas: Decimal; pct: Decimal; costo: Importe; usos: RepartoUso[] }
export interface Reparto {
  haUsadas: Decimal; haSinUsar: Decimal; costoSinUso: Importe; costoHaUsada: Importe | null; lotes: RepartoLote[];
  /** FB-178: con contratos por uso. Lo sin usar que carga la agricultura y el costo de los contratos de ganadería. */
  porUso?: { sinUsoAgricola: { ha: Decimal; costo: Importe }; ganadero: { ha: Decimal; costo: Importe } };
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

const sumaI = (a: Importe, b: Importe): Importe => ({ ars: a.ars.add(b.ars), usd: a.usd === null || b.usd === null ? null : a.usd.add(b.usd) });
const ceroI = (): Importe => ({ ars: new Decimal(0), usd: new Decimal(0) });

/**
 * FB-178: reparto con varios contratos. Los de «campo entero» se reparten entre todos los usos (como siempre); los de
 * agricultura, solo entre los cultivos; los de ganadería, entre el ganado (su costo entero va a la ganadería).
 */
export function repartoContratos(costo: CostoCampania, haCampo: Decimal, lotes: { loteId: number; lote: string; superficie: Decimal | null; usos: UsoLote[] }[]): Reparto {
  const grupos: [UsoContrato, UsoLote["tipo"] | null][] = [["TODOS", null], ["AGRICOLA", "CULTIVO"], ["GANADERO", "GANADO"]];
  const partes = grupos.flatMap(([g, tipo]) => {
    const ks = costo.contratos.filter((k) => k.uso === g);
    if (!ks.length) return [];
    const total = ks.reduce((a, k) => sumaI(a, k.costo.total), ceroI());
    const ha = ks.reduce((a, k) => a.add(k.costo.haBase), new Decimal(0));
    const r = repartirCosto(total, ha, tipo ? lotes.map((l) => ({ ...l, usos: l.usos.filter((u) => u.tipo === tipo) })) : lotes);
    for (const l of r.lotes) for (const u of l.usos) u.grupo = g;
    return [{ g, r, total, ha }];
  });
  if (!partes.length) return repartirCosto(costo.total, haCampo, lotes);
  if (partes.length === 1 && partes[0].g === "TODOS") return partes[0].r;
  const porLote = new Map<number, RepartoLote>();
  for (const { r } of partes) for (const l of r.lotes) {
    const x = porLote.get(l.loteId);
    if (!x) { porLote.set(l.loteId, { ...l, usos: [...l.usos] }); continue; }
    x.usos.push(...l.usos);
    x.haFisicas = x.superficie !== null && x.superficie.gt(0) ? Decimal.min(x.superficie, x.haFisicas.add(l.haFisicas)) : x.haFisicas.add(l.haFisicas);
    x.costo = sumaI(x.costo, l.costo);
  }
  const orden = lotes.map((l) => l.loteId);
  const haUsadas = partes.reduce((a, p) => a.add(p.r.haUsadas), new Decimal(0));
  const total = partes.reduce((a, p) => sumaI(a, p.total), ceroI());
  // Lo sin usar que carga la agricultura: el de sus contratos y, de los de campo entero, la parte de los cultivos
  const sinUso = { ha: new Decimal(0), costo: ceroI() };
  for (const p of partes) {
    if (p.g === "GANADERO") continue;
    let parte = new Decimal(1);
    if (p.g === "TODOS") {
      const ha = (tipo: UsoLote["tipo"]) => p.r.lotes.reduce((a, l) => { const s = l.usos.reduce((x, u) => x.add(u.ha), new Decimal(0)); return a.add(s.gt(0) ? l.haFisicas.mul(l.usos.filter((u) => u.tipo === tipo).reduce((x, u) => x.add(u.ha), new Decimal(0))).div(s) : 0); }, new Decimal(0));
      const agri = ha("CULTIVO"), gan = ha("GANADO");
      parte = agri.add(gan).gt(0) ? agri.div(agri.add(gan)) : new Decimal(1);
    }
    sinUso.ha = sinUso.ha.add(p.r.haSinUsar.mul(parte));
    sinUso.costo = sumaI(sinUso.costo, { ars: p.r.costoSinUso.ars.mul(parte), usd: p.r.costoSinUso.usd === null ? null : p.r.costoSinUso.usd.mul(parte) });
  }
  const gan = partes.find((p) => p.g === "GANADERO");
  return {
    haUsadas, haSinUsar: partes.reduce((a, p) => a.add(p.r.haSinUsar), new Decimal(0)),
    costoSinUso: partes.reduce((a, p) => sumaI(a, p.r.costoSinUso), ceroI()),
    costoHaUsada: haUsadas.gt(0) ? { ars: r2(total.ars.div(haUsadas)), usd: total.usd === null ? null : r2(total.usd.div(haUsadas)) } : null,
    lotes: [...porLote.values()].sort((x, y) => orden.indexOf(x.loteId) - orden.indexOf(y.loteId)),
    porUso: {
      sinUsoAgricola: { ha: sinUso.ha.toDecimalPlaces(2), costo: { ars: r2(sinUso.costo.ars), usd: sinUso.costo.usd === null ? null : r2(sinUso.costo.usd) } },
      ganadero: { ha: gan?.ha ?? new Decimal(0), costo: gan?.total ?? ceroI() },
    },
  };
}

/** Ha sin usar que carga la agricultura y su costo (sin la parte de la ganadería). */
export function sinUsoAgricola(reparto: Reparto): { ha: Decimal; costo: Importe } {
  if (reparto.porUso) return reparto.porUso.sinUsoAgricola;
  const sep = separarGanaderia(reparto);
  const tot = sep.agricola.ha.add(sep.ganaderia.ha);
  const parte = tot.gt(0) ? sep.agricola.ha.div(tot) : new Decimal(1);
  return { ha: reparto.haSinUsar.mul(parte).toDecimalPlaces(2), costo: { ars: reparto.costoSinUso.ars.mul(parte).toDecimalPlaces(2), usd: reparto.costoSinUso.usd === null ? null : reparto.costoSinUso.usd.mul(parte).toDecimalPlaces(2) } };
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

/** Contrato vigente en la campaña (sin fechas: siempre). */
const contratoEnCiclo = (k: { inicio: Date | null; vencimiento: Date | null }, ciclo: string) => {
  const l = limitesCiclo(ciclo);
  return !l || ((k.inicio === null || k.inicio < l.fin) && (k.vencimiento === null || k.vencimiento >= l.ini));
};

export interface OpcionesRs { rs?: number | null; predeterminada?: number | null }

/** Costo y reparto de un campo en una campaña. */
export async function costoCampoEnCiclo(campoId: number, ciclo: string, tabla?: TablaCotizaciones, hoy = new Date(), rs: OpcionesRs = {}) {
  const t = tabla ?? (await cargarTabla());
  const [campo] = await cargarCampos(ciclo, campoId, true);
  if (!campo) throw new Error("Campo inexistente");
  return calcularCampo(campo, ciclo, t, hoy, rs);
}

type CampoCompleto = Awaited<ReturnType<typeof cargarCampos>>[number];
async function cargarCampos(ciclo: string, campoId?: number, inclusoInactivo = false) {
  return prisma.campo.findMany({
    where: { ...(inclusoInactivo ? {} : { activo: true }), ...(campoId ? { id: campoId } : {}) },
    orderBy: { nombre: "asc" },
    include: {
      lotes: {
        where: { activo: true }, orderBy: { nombre: "asc" },
        include: { siembras: { where: { activo: true }, include: { cultivo: { include: { productoCarga: { select: { id: true, nombre: true } } } }, campania: true, cosechas: { where: { activo: true }, select: { toneladas: true, precioTn: true } } } }, usosGanaderos: { where: { activo: true } } },
      },
      contratos: { where: { activo: true }, orderBy: { id: "asc" }, include: { razonSocial: { select: { nombre: true } } } },
      pagosArrendamiento: { where: { ciclo, anulado: false }, orderBy: { fecha: "asc" } },
    },
  });
}

/**
 * Con filtro de razón social (FB-179): solo sus contratos, y los usos del campo que le corresponden (los cultivos son
 * de la razón social de los contratos de agricultura o de campo entero; el ganado, de los de ganadería o campo entero;
 * si el campo no tiene contratos para ese uso, de la predeterminada).
 */
function calcularCampo(campo: CampoCompleto, ciclo: string, tabla: TablaCotizaciones, hoy: Date, o: OpcionesRs = {}) {
  const haLotes = campo.lotes.reduce((a, l) => a.add(d(l.superficie)), new Decimal(0));
  const vigentes = campo.contratos.filter((k) => contratoEnCiclo(k, ciclo));
  const rsDe = (k: { razonSocialId: number | null }) => rsEfectiva(k.razonSocialId, o.predeterminada ?? null);
  const contratos = o.rs ? vigentes.filter((k) => rsDe(k) === o.rs) : vigentes;
  const usoEsDeRs = (tipo: UsoLote["tipo"]) => {
    if (!o.rs) return true;
    const cubren = vigentes.filter((k) => k.uso === "TODOS" || k.uso === (tipo === "CULTIVO" ? "AGRICOLA" : "GANADERO"));
    return cubren.length ? cubren.some((k) => rsDe(k) === o.rs) : o.rs === (o.predeterminada ?? null);
  };
  // FB-219: producción de la campaña por cultivo (para los contratos a «% de cosecha»)
  const prod = new Map<string, ProduccionCultivo & { valor: Decimal; tnConPrecio: Decimal }>();
  for (const l of campo.lotes) for (const s of l.siembras.filter((x) => cicloDe(x.campania) === ciclo)) {
    const x = prod.get(s.cultivo.nombre) ?? { cultivo: s.cultivo.nombre, grano: granoDe(s.cultivo.productoCarga?.nombre ?? s.cultivo.nombre), productoId: s.cultivo.productoCarga?.id ?? null, tn: new Decimal(0), ha: new Decimal(0), precioTn: null, valor: new Decimal(0), tnConPrecio: new Decimal(0) };
    x.ha = x.ha.add(d(s.superficieSembrada));
    for (const c of s.cosechas) { x.tn = x.tn.add(d(c.toneladas)); if (c.precioTn) { x.valor = x.valor.add(d(c.toneladas).mul(d(c.precioTn))); x.tnConPrecio = x.tnConPrecio.add(d(c.toneladas)); } }
    prod.set(s.cultivo.nombre, x);
  }
  // Precio por tonelada: el promedio de las cosechas con precio (si todas lo tienen); si no, la pizarra
  const produccion = [...prod.values()].map((x) => ({ cultivo: x.cultivo, grano: x.grano, productoId: x.productoId, tn: x.tn, ha: x.ha, precioTn: x.tnConPrecio.gt(0) && x.tnConPrecio.eq(x.tn) ? x.valor.div(x.tn) : null }));
  const costo = costoCampania(campo, contratos, haLotes, campo.pagosArrendamiento, ciclo, tabla, hoy, produccion);
  const lotes = campo.lotes.map((l) => ({
    loteId: l.id, lote: l.nombre, superficie: l.superficie === null ? null : d(l.superficie),
    usos: [
      ...l.siembras.filter((s) => cicloDe(s.campania) === ciclo).map((s): UsoLote => ({ clave: `s${s.id}`, tipo: "CULTIVO", siembraId: s.id, usoId: null, etiqueta: s.cultivo.nombre, ha: d(s.superficieSembrada) })),
      ...l.usosGanaderos.filter((u) => usoEnCiclo(u, ciclo)).map((u): UsoLote => ({ clave: `g${u.id}`, tipo: "GANADO", siembraId: null, usoId: u.id, etiqueta: "Ganadería", ha: d(u.hectareas) })),
    ].filter((u) => u.ha.gt(0) && usoEsDeRs(u.tipo)),
  }));
  const haCampo = campo.superficieTotal !== null ? d(campo.superficieTotal) : haLotes;
  const reparto = repartoContratos(costo, haCampo, lotes);
  // Con filtro y sin nada de esa razón social en el campo: no se muestra
  const vacio = !!o.rs && !contratos.length && !lotes.some((l) => l.usos.length);
  return { campo, costo, reparto, vacio };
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
export async function costosCampania(ciclo: string, opciones: { campoId?: number; hoy?: Date; rs?: number | null } = {}) {
  const hoy = opciones.hoy ?? new Date();
  const [tabla, campos, rss] = await Promise.all([cargarTabla(), cargarCampos(ciclo, opciones.campoId), razonesSociales()]);
  const cache = new Map<string, Decimal>();
  const res = [];
  for (const campo of campos) {
    const { costo, reparto, vacio } = calcularCampo(campo, ciclo, tabla, hoy, { rs: opciones.rs, predeterminada: rss.predeterminada });
    if (vacio || (!reparto.lotes.length && costo.total.ars.isZero() && !costo.contratos.length)) continue; // campo sin nada en esta campaña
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
  datos: { campoId: number; contratoId?: number | null; ciclo: string; fecha: string; cantidad: string; observaciones?: string | null }, usuarioId: number,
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
    // FB-178: cada pago es de un contrato del campo (si tiene uno solo, ese)
    const activos = await tx.contratoArrendamiento.findMany({ where: { campoId: campo.id, activo: true } });
    const k = datos.contratoId ? activos.find((x) => x.id === datos.contratoId) : activos.length === 1 ? activos[0] : undefined;
    if (!k) return { ok: false as const, error: activos.length ? "Elegí a qué contrato corresponde el pago" : "Primero cargá el contrato de arrendamiento en la ficha del campo" };
    const c = contratoDe(k);
    if (!c) return { ok: false as const, error: "El contrato está incompleto: revisá la forma y el valor por ha" };
    // FB-219: un contrato a «% de cosecha» se paga en pesos
    const enPesos = c.forma === "PCT_COSECHA";
    const fp = enPesos ? { forma: "MONTO_HA" as const, moneda: "ARS" as const, grano: null } : { forma: c.forma, moneda: c.moneda, grano: c.grano };
    const v = valuar({ ...fp, cantidad }, fecha, tabla, true);
    if ("error" in v) return { ok: false as const, error: v.error };
    const p = await tx.pagoArrendamiento.create({
      data: {
        campoId: campo.id, contratoId: k.id, ciclo: datos.ciclo, fecha, forma: fp.forma, cantidad: cantidad.toString(), moneda: fp.moneda, grano: fp.grano,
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
  // FB-178: los contratos de ganadería van enteros a la ganadería (aunque en la campaña no haya ganado cargado)
  if (reparto.porUso && reparto.porUso.ganadero.ha.gt(0)) {
    const deContratos = reparto.lotes.flatMap((l) => l.usos).filter((u) => u.grupo === "GANADERO").reduce((a, u) => sumar(a, u.costo), z());
    res.ganaderia.costo = sumar({ ars: res.ganaderia.costo.ars.sub(deContratos.ars), usd: res.ganaderia.costo.usd === null || deContratos.usd === null ? null : res.ganaderia.costo.usd.sub(deContratos.usd) }, reparto.porUso.ganadero.costo);
    res.ganaderia.ha = Decimal.max(res.ganaderia.ha, reparto.porUso.ganadero.ha);
  }
  res.agricola.ha = res.agricola.ha.toDecimalPlaces(2);
  res.ganaderia.ha = res.ganaderia.ha.toDecimalPlaces(2);
  return res;
}

/**
 * Ganadería (FB-078): lotes con ganado en la campaña y la parte del costo del campo que les corresponde (la que se
 * saca del costo agrícola). Sin calcular resultados de cultivos: solo campos, usos y reparto.
 */
export async function ganaderiaCampania(ciclo: string, hoy = new Date(), rs: number | null = null) {
  const [tabla, campos, rss] = await Promise.all([cargarTabla(), cargarCampos(ciclo), razonesSociales()]);
  const filas: { campoId: number; campo: string; loteId: number; lote: string; usoId: number; ha: Decimal; desde: Date; hasta: Date | null; observaciones: string | null; pct: Decimal; costo: Importe }[] = [];
  for (const campo of campos) {
    const { reparto } = calcularCampo(campo, ciclo, tabla, hoy, { rs, predeterminada: rss.predeterminada });
    for (const l of reparto.lotes) for (const u of l.usos.filter((x) => x.tipo === "GANADO")) {
      const uso = campo.lotes.find((x) => x.id === l.loteId)?.usosGanaderos.find((x) => x.id === u.usoId);
      filas.push({ campoId: campo.id, campo: campo.nombre, loteId: l.loteId, lote: l.lote, usoId: u.usoId!, ha: u.ha, desde: uso?.desde ?? new Date(0), hasta: uso?.hasta ?? null, observaciones: uso?.observaciones ?? null, pct: u.pct, costo: u.costo });
    }
  }
  const total = filas.reduce((a, f) => ({ ars: a.ars.add(f.costo.ars), usd: a.usd === null || f.costo.usd === null ? null : a.usd.add(f.costo.usd) }), { ars: new Decimal(0), usd: new Decimal(0) as Decimal | null });
  return { ciclo, filas, total, ha: filas.reduce((a, f) => a.add(f.ha), new Decimal(0)) };
}
