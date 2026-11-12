// Estado de resultados agrícola por campo y campaña (FB-084).
//   Ingreso = toneladas netas de cada viaje de mercadería propia × pizarra de Rosario del día (FB-085); sin viajes, lo
//   cargado en Cosechas.
//   − Semilla, herbicidas, fertilizantes: insumos consumidos en las labores (por categoría del artículo) y gastos
//     agrícolas de esa categoría.
//   − Movimiento de suelo previo, comisiones de fumigadores / fertilizadores / drones: labores de ese tipo (lo cargado
//     como servicio o, si no tiene importe, ha × precio por ha vigente del tipo de labor).
//   − Combustible: cargas imputadas a las labores. Combustibles varios: gastos de esa categoría o del ciclo.
//   − Mano de obra: gasto del ciclo repartido entre todos los campos según las ha sembradas. Luz e internet: por campo.
//   − Arrendamiento: la parte agrícola del costo del campo (FB-080; la ganadería va aparte).
//   − Servicios de terceros: labores con contratista que no son de los tipos anteriores, y gastos de esa categoría.
//   − Comisión de ingenieros: comisiones agrícolas calculadas de las siembras.
//   − Servicios de planta (FB-165): secado, paritaria, fumigación e inhibidor de los ingresos a planta del cereal propio
//     de ese campo (no se facturan): neto en pesos, de la campaña del ingreso o, si no tiene, por su fecha.
// No incluye el flete con camiones propios (está en el resultado de camiones) ni la maquinaria propia.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { razonesSociales, rsEfectiva } from "../razonesSociales";
import { cargarTabla, enMoneda, type TablaCotizaciones } from "../cotizaciones";
import { costosCampania, separarGanaderia, type Importe } from "./arrendamiento";
import { limitesCiclo } from "./ocupacion";

const d = (v: { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const LINEAS_AGRO = [
  ["ingreso", "Ingreso (neto × pizarra del día)"],
  ["semilla", "Semilla"],
  ["movSuelo", "Movimiento de suelo previo"],
  ["herbicida", "Herbicidas y fitosanitarios"],
  ["fertilizante", "Fertilizantes"],
  ["combustible", "Combustible"],
  ["combustiblesVarios", "Combustibles varios"],
  ["manoObra", "Mano de obra"],
  ["luz", "Luz"],
  ["internet", "Internet"],
  ["arrendamiento", "Arrendamiento"],
  ["serviciosTerceros", "Servicios de terceros"],
  ["planta", "Servicios de planta (secado, paritaria…)"],
  ["comIngenieros", "Comisión ingenieros"],
  ["comFumigadores", "Comisión fumigadores"],
  ["comFertilizadores", "Comisión fertilizadores"],
  ["comDrones", "Comisión drones"],
  ["otros", "Otros gastos"],
] as const;
export type LineaAgro = (typeof LINEAS_AGRO)[number][0];

export const RUBROS_CICLO: Record<string, string> = { MANO_DE_OBRA: "Mano de obra", LUZ: "Luz", INTERNET: "Internet", COMBUSTIBLES_VARIOS: "Combustibles varios", SERVICIOS_TERCEROS: "Servicios de terceros", OTRO: "Otros" };
const LINEA_RUBRO: Record<string, LineaAgro> = { MANO_DE_OBRA: "manoObra", LUZ: "luz", INTERNET: "internet", COMBUSTIBLES_VARIOS: "combustiblesVarios", SERVICIOS_TERCEROS: "serviciosTerceros", OTRO: "otros" };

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
  return null;
}

/** Categoría de gasto agrícola → línea (por nombre; las categorías son configurables). */
export function lineaDeCategoria(nombre: string): LineaAgro {
  const n = norm(nombre);
  const reglas: [RegExp, LineaAgro][] = [
    [/combustibles? varios/, "combustiblesVarios"], [/combustib|gasoil|gas oil|nafta/, "combustible"], [/semill/, "semilla"], [/suelo/, "movSuelo"],
    [/herbic|agroquim|fitosan|fungic|insectic/, "herbicida"], [/fertiliz/, "fertilizante"], [/mano de obra|sueldo|jornal/, "manoObra"],
    [/\bluz\b|electric|energia/, "luz"], [/internet/, "internet"], [/arrend|alquiler/, "arrendamiento"], [/ingenier|agronom|asesor/, "comIngenieros"],
    [/dron/, "comDrones"], [/fumig/, "comFumigadores"], [/servicio|tercer|contrat/, "serviciosTerceros"],
  ];
  return reglas.find(([re]) => re.test(n))?.[1] ?? "otros";
}

/** Precio por ha vigente de un tipo de labor en una fecha (el último con «desde» ≤ fecha). */
export function precioHaVigente(tarifas: { tipoLaborId: number; desde: Date; precioHa: { toString(): string } }[], tipoLaborId: number, fecha: Date): Decimal | null {
  const t = tarifas.filter((x) => x.tipoLaborId === tipoLaborId && x.desde <= fecha).sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
  return t ? d(t.precioHa) : null;
}

export interface ItemAgro { linea: LineaAgro; ars: Decimal; usd: Decimal | null; fecha: Date | null; detalle: string; href?: string }
export interface LineaResultado { ars: Decimal; usd: Decimal | null; items: ItemAgro[] }
export interface EstadoCampo { campoId: number; campo: string; ha: Decimal; lineas: Record<LineaAgro, LineaResultado>; costos: Importe; resultado: Importe; avisos: string[] }

const item = (linea: LineaAgro, ars: Decimal, fecha: Date | null, detalle: string, tabla: TablaCotizaciones, href?: string): ItemAgro =>
  ({ linea, ars: r2(ars), usd: ars.isZero() ? new Decimal(0) : fecha ? enMoneda(ars, fecha, "USD", tabla) : null, fecha, detalle, href });
const fmt = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");

/** Estado de resultados de cada campo con siembras en la campaña (ciclo) y el total. */
export async function estadoAgricola(ciclo: string, opciones: { hoy?: Date; rs?: number | null } = {}) {
  const rs = opciones.rs ?? null;
  const [base, tabla, tarifas, gastosTodos, rss] = await Promise.all([
    costosCampania(ciclo, { hoy: opciones.hoy, rs }),
    cargarTabla(),
    prisma.tarifaLaborHa.findMany(),
    prisma.gastoAgroCiclo.findMany({ where: { ciclo, anulado: false }, include: { campo: true, razonSocial: { select: { nombre: true } } }, orderBy: { fecha: "asc" } }),
    razonesSociales(),
  ]);
  // FB-179: con filtro de razón social, solo los gastos imputados a ella (vacío = la predeterminada)
  const deRs = (id: number | null) => !rs || rsEfectiva(id, rss.predeterminada) === rs;
  const gastosCiclo = gastosTodos.filter((g) => deRs(g.razonSocialId));
  // FB-165: servicios de planta del cereal propio (no se facturan): gasto del campo en la campaña
  const lim = limitesCiclo(ciclo);
  const planta = (await prisma.ingresoPlanta.findMany({
    where: { anulado: false, operacion: "PROPIO", campoId: { not: null }, netoServicios: { gt: 0 } },
    include: { campania: { select: { ciclo: true, nombre: true } }, producto: { select: { nombre: true } }, lote: { select: { nombre: true } } },
  })).filter((i) => (i.campania ? (i.campania.ciclo ?? /\d{4}\/\d{4}/.exec(i.campania.nombre)?.[0]) === ciclo : !!lim && i.fecha >= lim.ini && i.fecha < lim.fin));
  const usosCultivo = base.campos.flatMap((c) => c.usos.filter((u) => u.tipo === "CULTIVO" && u.siembraId));
  const siembras = await prisma.siembra.findMany({
    where: { id: { in: usosCultivo.map((u) => u.siembraId!) } },
    include: {
      cultivo: true, lote: true,
      labores: { where: { anulada: false }, include: { tipoLabor: true, contratista: true, consumos: { include: { articulo: true } }, cargasCombustible: { where: { activo: true } } } },
      distribuciones: { where: { gasto: { anulado: false } }, include: { gasto: { include: { categoria: true } } } },
      comisiones: { where: { estado: { not: "ANULADA" } } },
    },
  });
  const haCampo = new Map(base.campos.map((c) => [c.campoId, c.usos.filter((u) => u.tipo === "CULTIVO").reduce((a, u) => a.add(u.ha), new Decimal(0))]));
  const haTotal = [...haCampo.values()].reduce((a, x) => a.add(x), new Decimal(0));

  const campos: EstadoCampo[] = [];
  for (const c of base.campos) {
    const ha = haCampo.get(c.campoId) ?? new Decimal(0);
    const items: ItemAgro[] = [];
    const avisos: string[] = [];
    for (const u of c.usos.filter((x) => x.tipo === "CULTIVO")) {
      const s = siembras.find((x) => x.id === u.siembraId);
      const nombre = `${u.etiqueta} · lote ${u.lote}`;
      items.push({ linea: "ingreso", ars: u.ingreso.ars, usd: u.ingreso.usd, fecha: null, detalle: `${nombre}: cosechas cargadas` });
      items.push({ linea: "arrendamiento", ars: u.costo.ars, usd: u.costo.usd, fecha: null, detalle: `${nombre}: ${u.ha.toString()} ha` });
      if (!s) continue;
      for (const l of s.labores) {
        const href = `/labores/${l.id}`;
        for (const m of l.consumos) items.push(item(lineaDeArticulo(m.articulo.categoria), d(m.costoTotal).abs(), l.fecha, `${m.articulo.nombre} (${l.tipoLabor.nombre} ${fmt(l.fecha)}, ${nombre})`, tabla, href));
        for (const cc of l.cargasCombustible) items.push(item("combustible", d(cc.importe), cc.fecha, `${d(cc.litros).toString()} l (${l.tipoLabor.nombre} ${fmt(l.fecha)}, ${nombre})`, tabla, href));
        const linea = lineaDeLabor(l.tipoLabor.nombre) ?? (l.contratistaId ? "serviciosTerceros" : "otros");
        let servicio = d(l.costoServicio), detalle = `${l.tipoLabor.nombre} ${fmt(l.fecha)} · ${d(l.hectareas).toString()} ha${l.contratista ? ` · ${l.contratista.razonSocial}` : ""} (${nombre})`;
        if (servicio.isZero() && ["comFumigadores", "comFertilizadores", "comDrones", "movSuelo"].includes(linea)) {
          const p = precioHaVigente(tarifas, l.tipoLaborId, l.fecha);
          if (p) { servicio = d(l.hectareas).mul(p); detalle += ` · ${d(l.hectareas).toString()} ha × $ ${p.toString()} por ha`; }
          else if (linea !== "movSuelo") avisos.push(`${l.tipoLabor.nombre} del ${fmt(l.fecha)} (${nombre}) sin importe ni precio por ha cargado`);
        }
        if (!servicio.isZero()) items.push(item(linea, servicio, l.fecha, detalle, tabla, href));
      }
      for (const g of s.distribuciones.filter((x) => deRs(x.gasto.razonSocialId))) items.push(item(lineaDeCategoria(g.gasto.categoria.nombre), d(g.importe), g.gasto.fecha, `${g.gasto.categoria.nombre}: ${g.gasto.descripcion} (${nombre})`, tabla));
      for (const k of s.comisiones) items.push(item("comIngenieros", d(k.importe), k.fecha, `${k.beneficiario}: ${d(k.porcentaje).toString()} % sobre ${d(k.baseImporte).toDecimalPlaces(0).toString()} (${nombre})`, tabla));
    }
    // Arrendamiento: lo que no se asignó a un cultivo (ha sin usar, sin la parte de la ganadería) también es costo agrícola
    const gan = separarGanaderia(c.reparto).ganaderia.costo;
    const agricola = { ars: c.costo.total.ars.sub(gan.ars), usd: c.costo.total.usd === null || gan.usd === null ? null : c.costo.total.usd.sub(gan.usd) };
    const asignado = items.filter((i) => i.linea === "arrendamiento");
    const resto = { ars: r2(agricola.ars.sub(asignado.reduce((a, i) => a.add(i.ars), new Decimal(0)))), usd: agricola.usd === null || asignado.some((i) => i.usd === null) ? null : r2(agricola.usd.sub(asignado.reduce((a, i) => a.add(i.usd!), new Decimal(0)))) };
    if (resto.ars.abs().gte(1)) items.push({ linea: "arrendamiento", ars: resto.ars, usd: resto.usd, fecha: null, detalle: `Ha sin usar del campo (${c.reparto.haSinUsar.toString()} ha, parte agrícola)` });
    if (c.costo.error) avisos.push(`Arrendamiento: ${c.costo.error}`);
    for (const g of gastosCiclo) {
      const linea = LINEA_RUBRO[g.rubro] ?? "otros";
      if (g.campoId === c.campoId) items.push(item(linea, d(g.importe), g.fecha, `${g.descripcion} (de este campo)`, tabla));
      else if (g.campoId === null && haTotal.gt(0) && ha.gt(0)) {
        const parte = d(g.importe).mul(ha).div(haTotal);
        items.push(item(linea, parte, g.fecha, `${g.descripcion}: ${ha.toString()} de ${haTotal.toString()} ha sembradas (${ha.div(haTotal).mul(100).toDecimalPlaces(1).toString()} %)`, tabla));
      }
    }
    for (const i of planta.filter((x) => x.campoId === c.campoId))
      items.push(item("planta", d(i.netoServicios), i.fecha, `Ingreso a planta I-${String(i.numero).padStart(5, "0")} · ${i.producto.nombre}${i.lote ? ` · lote ${i.lote.nombre}` : ""}`, tabla, `/planta/${i.id}`));
    const lineas = Object.fromEntries(LINEAS_AGRO.map(([k]) => {
      const its = items.filter((i) => i.linea === k && !i.ars.isZero());
      return [k, { ars: r2(its.reduce((a, i) => a.add(i.ars), new Decimal(0))), usd: its.some((i) => i.usd === null) ? null : r2(its.reduce((a, i) => a.add(i.usd!), new Decimal(0))), items: its }];
    })) as Record<LineaAgro, LineaResultado>;
    const costos = sumaImportes(LINEAS_AGRO.filter(([k]) => k !== "ingreso").map(([k]) => lineas[k]));
    campos.push({ campoId: c.campoId, campo: c.campo, ha, lineas, costos, resultado: resta(lineas.ingreso, costos), avisos });
  }
  const total = Object.fromEntries(LINEAS_AGRO.map(([k]) => [k, sumaImportes(campos.map((c) => c.lineas[k]))])) as Record<LineaAgro, Importe>;
  const costos = sumaImportes(campos.map((c) => c.costos));
  return { ciclo, campos, total: { lineas: total, costos, resultado: resta(total.ingreso, costos), ha: haTotal }, gastosCiclo };
}

function sumaImportes(xs: { ars: Decimal; usd: Decimal | null }[]): Importe {
  return { ars: r2(xs.reduce((a, x) => a.add(x.ars), new Decimal(0))), usd: xs.some((x) => x.usd === null) ? null : r2(xs.reduce((a, x) => a.add(x.usd!), new Decimal(0))) };
}
function resta(a: Importe, b: Importe): Importe {
  return { ars: r2(a.ars.sub(b.ars)), usd: a.usd === null || b.usd === null ? null : r2(a.usd.sub(b.usd)) };
}
