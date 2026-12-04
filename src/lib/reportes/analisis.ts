// FB-307: «Descargar todo para análisis»: un solo Excel con una hoja por tema (camiones, viajes, campos, cosechado y
// sin cosechar, arrendamientos a pagar, contratos de venta, stock de cereal, caja y bancos, deudas, stock e hacienda).
// Cada hoja sale de los mismos servicios que usan las pantallas y los reportes (no se recalcula con otra fórmula) y
// solo se incluye si el usuario tiene permiso para verla.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { tienePermiso } from "../auth-core";
import type { Hoja, ValorCelda } from "../xlsx";
import { textoCelda } from "./celdas";
import { reportePorId, type Celda, type ResultadoReporte } from "./catalogo";
import { datosConsulta as datosFlota, leerConsulta as leerFlota } from "../rentabilidadFlota/consulta";
import { tablaComparativo, tablaEstado } from "../rentabilidadFlota/tablas";
import { datosConsulta as datosAgro, leerConsulta as leerAgro } from "../agro/resultadoAgricolaConsulta";
import { tablaVista } from "../agro/resultadoAgricolaTablas";
import { costosCampania, describirContrato, unidadContrato, USOS_CONTRATO, type Importe } from "../agro/arrendamiento";
import { cicloActual } from "../agro/importarCampos";
import { resumenPorComprador } from "../planta/contratos";
import { stockConEgresos } from "../planta/egresos";
import { saldosCuentas } from "../finanzas/tesoreria";
import { TIPOS_CUENTA } from "../finanzas/calculos";
import { camposGanaderosEn, hoyAr } from "../agro/partesHacienda";
import { evolucionStock } from "../agro/stockHacienda";
import { CATEGORIAS_HACIENDA } from "../agro/haciendaCategorias";

type U = { permisos: string[]; nombre?: string; cuentas?: number[] | null };
export interface ParamsAnalisis { desde: string; hasta: string; ciclo: string } // meses AAAA-MM y campaña AAAA/AAAA

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Lee los parámetros (por defecto: los últimos 12 meses y la campaña actual). */
export function leerParams(sp: Record<string, string | undefined>, hoy = new Date()): ParamsAnalisis {
  const actual = hoy.toISOString().slice(0, 7);
  const hace11 = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 11, 1)).toISOString().slice(0, 7);
  const desde = MES.test(sp.desde ?? "") ? sp.desde! : hace11;
  const hasta = MES.test(sp.hasta ?? "") && sp.hasta! >= desde ? sp.hasta! : actual < desde ? desde : actual;
  return { desde, hasta, ciclo: /^\d{4}\/\d{4}$/.test(sp.ciclo ?? "") ? sp.ciclo! : cicloActual(hoy) };
}
const finDeMes = (m: string) => { const [a, mm] = m.split("-").map(Number); return new Date(Date.UTC(a, mm, 0)); };

const num = (v: Decimal.Value | { toString(): string } | null | undefined): number | null => (v === null || v === undefined ? null : Math.round(Number(v.toString()) * 100) / 100);
const celda = (v: Celda): ValorCelda => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
const ars = (i: Importe) => num(i.ars);
const usd = (i: Importe) => (i.usd === null ? null : num(i.usd));

/** Un reporte (columnas + filas + totales + notas) como hoja de Excel. */
function hojaDe(nombre: string, titulo: string, r: ResultadoReporte): Hoja {
  const filas: ValorCelda[][] = [r.columnas.map((c) => c.titulo), ...r.filas.map((f) => f.map(celda)), ...(r.totales ? [r.totales.map(celda)] : []), [], [titulo], ...(r.notas ?? []).map((x) => [x])];
  const destacar = new Set((r.estilos ?? []).flatMap((e, k) => (e === "resultado" || e === "bloque" ? [k + 1] : [])));
  if (r.totales) destacar.add(r.filas.length + 1);
  return { nombre, filas, titulos: true, destacar, anchos: r.columnas.map((col, i) => Math.min(48, Math.max(10, col.titulo.length + 2, ...r.filas.slice(0, 200).map((f) => textoCelda(f[i], col).length + 2)))) };
}
/** Hoja armada a mano (títulos + filas). */
const hojaSimple = (nombre: string, titulos: string[], filas: ValorCelda[][], notas: string[] = [], anchos?: number[]): Hoja =>
  ({ nombre, filas: [titulos, ...filas, ...(notas.length ? [[], ...notas.map((x) => [x])] : [])], titulos: true, anchos: anchos ?? titulos.map((t) => Math.max(12, Math.min(40, t.length + 4))) });

interface Tema { nombre: string; titulo: string; permisos: string[]; armar(): Promise<Hoja> }

/** Las hojas del análisis que el usuario puede ver, en orden, y un índice al principio. */
export async function armarAnalisis(u: U, p: ParamsAnalisis, hoy = new Date()): Promise<Hoja[]> {
  const desdeF = new Date(`${p.desde}-01T00:00:00Z`), hastaF = finDeMes(p.hasta);
  const periodo = `${p.desde} a ${p.hasta}`;
  const reporte = (id: string, nombre: string, extra: Partial<Parameters<NonNullable<ReturnType<typeof reportePorId>>["generar"]>[0]> = {}): Tema => {
    const r = reportePorId(id)!;
    return { nombre, titulo: `${r.nombre} · ${periodo}`, permisos: r.permisos, armar: async () => hojaDe(nombre, `${r.nombre} · ${r.filtros.includes("periodo") ? periodo : r.filtros.includes("fecha") ? `al ${hoy.toISOString().slice(0, 10)}` : "actual"}`, await r.generar({ desde: desdeF, hasta: hastaF, fecha: hoy, ...extra })) };
  };
  let flota: { c: Awaited<ReturnType<typeof leerFlota>>; d: Awaited<ReturnType<typeof datosFlota>> } | null = null;
  const datosDeFlota = async (nivel: "flota" | "camion") => {
    const c = await leerFlota({ vista: "estado", nivel, desde: p.desde, hasta: p.hasta });
    if (!flota) flota = { c, d: await datosFlota(c) };
    return { c, d: flota.d };
  };
  const agro = async (vista: "consolidado" | "campo" | "lote" | "cultivo") => {
    const c = await leerAgro({ vista, ciclo: p.ciclo });
    return hojaDe(`Agro - ${{ consolidado: "consolidado", campo: "por campo", lote: "por lote", cultivo: "por cultivo" }[vista]}`, `Estado de resultados agrícola · campaña ${p.ciclo}`, tablaVista(c, await datosAgro(c)));
  };
  let costos: Awaited<ReturnType<typeof costosCampania>> | null = null;
  const costosCiclo = async () => (costos ??= await costosCampania(p.ciclo, { hoy }));

  const temas: Tema[] = [
    // ── Transporte ──
    reporte("rentabilidad-camiones", "Camiones - rentabilidad"),
    { nombre: "Flota - estado resultados", titulo: `Rentabilidad de flota · estado de resultados de toda la flota · ${periodo}`, permisos: ["rentabilidad_flota.ver"],
      armar: async () => { const { c, d } = await datosDeFlota("flota"); return hojaDe("Flota - estado resultados", `Rentabilidad de flota · estado de resultados · flota completa · ${periodo}`, tablaEstado({ ...c, nivel: "flota", fila: null }, d)); } },
    { nombre: "Flota - por tractor", titulo: `Rentabilidad de flota · comparativo por tractor · ${periodo}`, permisos: ["rentabilidad_flota.ver"],
      armar: async () => { const { c, d } = await datosDeFlota("camion"); return hojaDe("Flota - por tractor", `Rentabilidad de flota · comparativo por tractor · ${periodo}`, tablaComparativo({ ...c, vista: "comparativo", nivel: "camion", fila: null }, d)); } },
    reporte("rentabilidad-viajes", "Viajes - rentabilidad"),
    reporte("rentabilidad-clientes", "Clientes - rentabilidad"),
    reporte("rentabilidad-choferes", "Choferes - rentabilidad"),
    reporte("rentabilidad-circuitos", "Circuitos - rentabilidad"),
    reporte("rentabilidad-fleteros", "Fleteros - rentabilidad"),
    reporte("comparativo-mensual", "Comparativo mensual"),
    reporte("combustible", "Combustible"),
    reporte("mantenimientos", "Mantenimientos"),
    // ── Agro ──
    { nombre: "Agro - consolidado", titulo: `Estado de resultados agrícola · consolidado · campaña ${p.ciclo}`, permisos: ["campos.ver"], armar: () => agro("consolidado") },
    { nombre: "Agro - por campo", titulo: `Estado de resultados agrícola · por campo · campaña ${p.ciclo}`, permisos: ["campos.ver"], armar: () => agro("campo") },
    { nombre: "Agro - por cultivo", titulo: `Estado de resultados agrícola · por cultivo · campaña ${p.ciclo}`, permisos: ["campos.ver"], armar: () => agro("cultivo") },
    { nombre: "Agro - por lote", titulo: `Estado de resultados agrícola · por lote · campaña ${p.ciclo}`, permisos: ["campos.ver"], armar: () => agro("lote") },
    { nombre: "Lotes - cosechado o no", titulo: `Cada uso de lote de la campaña ${p.ciclo}: si ya está cosechado, ingreso, costos (con el arrendamiento repartido) y margen`, permisos: ["campos.ver"],
      armar: async () => {
        const d = await costosCiclo();
        const usos = d.campos.flatMap((c) => c.usos);
        const filas = usos.map((x) => [x.campo, x.lote, x.tipo === "GANADO" ? "Ganadería" : "Cultivo", x.etiqueta, num(x.ha), x.tipo === "GANADO" ? "—" : x.cosechado ? "Cosechado" : "Sin cosechar",
          ars(x.ingreso), ars(x.costoProduccion), ars(x.costo), ars(x.costoTotal), ars(x.margen), usd(x.ingreso), usd(x.costoTotal), usd(x.margen)]);
        const sin = usos.filter((x) => x.tipo !== "GANADO" && !x.cosechado);
        return hojaSimple("Lotes - cosechado o no", ["Campo", "Lote", "Uso", "Cultivo / detalle", "Ha", "Estado", "Ingreso $", "Costo de producción $", "Arrendamiento repartido $", "Costo total $", "Margen $", "Ingreso US$", "Costo total US$", "Margen US$"], filas,
          [`Campaña ${p.ciclo}. Sin cosechar: ${sin.length} uso(s), ${num(sin.reduce((a, x) => a.add(x.ha), new Decimal(0)))} ha.`, "El arrendamiento de cada campo se reparte entre sus lotes y usos según las hectáreas (como en Costos por campaña). En dólares, cada movimiento con el dólar de su fecha (vacío si falta la cotización)."],
          [22, 18, 11, 26, 9, 14, 14, 16, 16, 14, 14, 13, 14, 13]);
      } },
    { nombre: "Arrendamientos", titulo: `Arrendamientos de la campaña ${p.ciclo}: total, pagado y lo que falta pagar por contrato`, permisos: ["campos.ver"],
      armar: async () => {
        const d = await costosCiclo();
        const filas: ValorCelda[][] = [];
        for (const c of d.campos) for (const k of c.costo.contratos) {
          const x = k.costo;
          const unidad = x.contrato ? unidadContrato(x.contrato) : "";
          filas.push([c.campo, c.tenencia === "PROPIO" ? "Propio (estimado)" : "Alquilado", k.arrendador ?? "", k.referencia ?? "", USOS_CONTRATO[k.uso] ?? k.uso, x.contrato ? describirContrato(x.contrato) : x.error ?? "Sin datos", num(x.haBase),
            num(x.cantidad), unidad, num(x.pagado.cantidad), x.pagado.pagos, num(x.pagado.ars), num(x.pagado.usd), num(x.pendiente.cantidad), num(x.pendiente.ars), num(x.pendiente.usd), num(x.total.ars), x.total.usd === null ? null : num(x.total.usd), [x.error, x.nota].filter(Boolean).join(" · ")]);
        }
        const tot = (i: number) => Math.round(filas.reduce((a, f) => a + (typeof f[i] === "number" ? (f[i] as number) : 0), 0) * 100) / 100;
        if (filas.length) filas.push(["Total", "", "", "", "", "", null, null, "", null, null, tot(11), tot(12), null, tot(14), tot(15), tot(16), tot(17), ""]);
        return hojaSimple("Arrendamientos", ["Campo", "Tenencia", "Arrendador", "Referencia", "Uso", "Contrato", "Ha", "Cantidad de la campaña", "Unidad", "Pagado (cantidad)", "Pagos", "Pagado $", "Pagado US$", "Falta pagar (cantidad)", "Falta pagar $", "Falta pagar US$", "Total $", "Total US$", "Nota"], filas,
          [`Campaña ${p.ciclo}. Lo pagado se valúa al día de cada pago; lo que falta, a la última cotización (como en Costos por campaña). En los campos propios el valor es estimado.`],
          [22, 16, 20, 12, 18, 30, 8, 14, 12, 14, 7, 14, 12, 16, 14, 13, 14, 12, 30]);
      } },
    reporte("ocupacion-campos", "Ocupación de campos"),
    reporte("ocupacion-lotes", "Ocupación por lote"),
    reporte("comparativo-campanias", "Comparativo de campañas"),
    // ── Planta ──
    { nombre: "Contratos de venta", titulo: "Contratos de venta por comprador y cereal", permisos: ["planta.ver"],
      armar: async () => {
        const fs = await resumenPorComprador();
        return hojaSimple("Contratos de venta", ["Comprador", "Cereal", "Contratos", "Pactado t", "Entregado t", "Pendiente de entregar t", "Aplicado a contrato t", "Pendiente de aplicar t", "Liquidado t", "Liquidado $", "Pendiente de liquidar t"],
          fs.map((f) => [f.comprador, f.cereal, f.contratos, num(f.pactado), num(f.entregado), num(f.saldo), num(f.aplicado), num(f.pendienteAplicar), num(f.liquidado), num(f.liquidadoArs), num(f.pendienteLiquidar)]),
          ["Mismo resumen que Planta → Contratos de venta."], [28, 12, 10, 12, 12, 16, 16, 16, 12, 16, 18]);
      } },
    { nombre: "Stock de cereal", titulo: "Stock de cereal en planta por cereal, dueño y silo", permisos: ["planta.ver"],
      armar: async () => {
        const fs = (await stockConEgresos()).filter((f) => f.kg || f.ingresado || f.egresado);
        const t = (k: number) => Math.round(k) / 1000;
        return hojaSimple("Stock de cereal", ["Cereal", "Dueño", "Silo", "Entró t", "Salió t", "Stock t"], fs.sort((a, b) => a.cereal.localeCompare(b.cereal) || a.duenio.localeCompare(b.duenio) || a.silo.localeCompare(b.silo)).map((f) => [f.cereal, f.duenio === "Propio" ? "Propio" : `${f.duenio} (acopio)`, f.silo, t(f.ingresado), t(f.egresado), t(f.kg)]),
          ["Toneladas con merma que entraron a planta menos las que salieron (sin los «directo» ni los anulados)."], [14, 28, 16, 12, 12, 12]);
      } },
    // ── Finanzas ──
    { nombre: "Caja y bancos", titulo: "Saldos de caja y bancos", permisos: ["tesoreria.ver"],
      armar: async () => {
        const ss = await saldosCuentas(false, u); // FB-319: solo sus cajas
        const filas: ValorCelda[][] = ss.map(({ cuenta, saldo }) => [TIPOS_CUENTA[cuenta.tipo] ?? cuenta.tipo, cuenta.nombre, cuenta.banco ?? "", num(saldo)]);
        filas.push(["Total", "", "", Math.round(ss.reduce((a, s) => a + Number(s.saldo), 0) * 100) / 100]);
        return hojaSimple("Caja y bancos", ["Tipo", "Cuenta", "Banco", "Saldo $"], filas, [`Saldos al ${hoy.toISOString().slice(0, 10)}.`], [10, 28, 20, 16]);
      } },
    reporte("deuda-clientes", "Deuda de clientes"),
    reporte("deuda-proveedores", "Deuda con proveedores"),
    reporte("stock-valorizado", "Stock valorizado"),
    reporte("compras", "Órdenes de compra"),
    // ── Hacienda ──
    { nombre: "Hacienda", titulo: "Stock de hacienda por campo y categoría", permisos: ["partes_hacienda.ver"],
      armar: async () => {
        const dia = hoyAr(hoy);
        const ganaderos = await camposGanaderosEn(dia, dia);
        const conMov = await prisma.campo.findMany({ where: { activo: true, id: { notIn: ganaderos.map((c) => c.id) }, OR: [{ movimientosHacienda: { some: {} } }, { trasladosRecibidos: { some: {} } }] }, select: { id: true, nombre: true } });
        const campos = [...ganaderos, ...conMov].sort((a, b) => a.nombre.localeCompare(b.nombre));
        const filas: ValorCelda[][] = [];
        for (const c of campos) {
          const ev = await evolucionStock(c.id, dia);
          filas.push([c.nombre, ...CATEGORIAS_HACIENDA.map((k) => ev.stock[k] ?? 0), ev.stock.NACIDOS ?? 0, ev.tieneBase ? ev.total : "sin stock inicial"]);
        }
        return hojaSimple("Hacienda", ["Campo", ...CATEGORIAS_HACIENDA.map((k) => k.charAt(0) + k.slice(1).toLowerCase()), "Nacidos sin clasificar", "Total"], filas, [`Stock calculado al ${dia} (como en Ganadería → Stock).`]);
      } },
  ];

  const hojas: Hoja[] = [];
  const indice: ValorCelda[][] = [];
  for (const t of temas) {
    if (!tienePermiso(u, t.permisos)) continue;
    try {
      const h = await t.armar();
      hojas.push(h);
      indice.push([h.nombre, t.titulo, Math.max(0, h.filas.length - 1)]);
    } catch (e) {
      indice.push([t.nombre, `${t.titulo} — NO SE PUDO ARMAR: ${(e as Error).message}`, null]);
    }
  }
  const generado = new Date(hoy.getTime() - 3 * 3600000).toISOString().replace("T", " ").slice(0, 16);
  return [
    { nombre: "Índice", filas: [["Hoja", "Qué tiene", "Filas"], ...indice, [], [`Generado el ${generado}${u.nombre ? ` por ${u.nombre}` : ""}`], [`Transporte: ${periodo} · Agro: campaña ${p.ciclo}`], ["Los números salen de las mismas pantallas del sistema. Importes en pesos sin IVA salvo que diga US$."]], titulos: true, anchos: [26, 90, 8] },
    ...hojas,
  ];
}
