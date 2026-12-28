// Gastos agrícolas: se cargan UNA vez y se distribuyen entre siembras (distribución guardada como snapshot).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { prorratear, type BaseProrrateo } from "./calculos";
import { cargarTabla } from "../cotizaciones";

export interface EntradaGasto {
  fecha: string;
  /** FB-275: el ciclo (ej. 2026/2027) y los cultivos entre los que se reparte (vacío: todos). Legado: una campaña. */
  ciclo?: string;
  cultivoIds?: string[];
  campaniaId?: string;
  categoriaId: string;
  descripcion: string;
  proveedorId?: string;
  importe: string;
  clase: string;
  metodo: string;
  campoId?: string;
  siembraId?: string; // DIRECTO
  valores?: Record<string, string>; // siembraId → % (PORCENTAJE) o importe (MANUAL)
  razonSocialId?: string; // FB-179: a qué razón social se imputa (vacío = la predeterminada)
  /** FB-274: moneda del importe (ARS por defecto) y cotización del dólar divisa (si no viene, la del día del gasto) */
  moneda?: string;
  cotizacion?: string;
  /** FB-437: fecha de pago (aaaa-mm-dd): hasta ese día el dólar se actualiza solo (la cotización cargada no se usa) */
  cotizacionHasta?: string;
  esDemo?: boolean;
}

const ent = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** Siembras candidatas del ciclo (de los cultivos elegidos; opcionalmente de un campo) con sus bases de distribución. */
export async function basesDistribucion(sel: { ciclo?: string | null; cultivoIds?: number[]; campaniaId?: number | null }, campoId: number | null) {
  const porCiclo = sel.ciclo ? { campania: { OR: [{ ciclo: sel.ciclo }, { ciclo: null, nombre: { contains: sel.ciclo } }] }, ...(sel.cultivoIds?.length ? { cultivoId: { in: sel.cultivoIds } } : {}) } : { campaniaId: sel.campaniaId ?? -1 };
  const siembras = await prisma.siembra.findMany({
    where: { activo: true, ...porCiclo, ...(campoId ? { lote: { campoId } } : {}) },
    include: { cosechas: { where: { activo: true } }, cultivo: { select: { nombre: true } }, lote: { select: { nombre: true, campo: { select: { nombre: true } } } } },
    orderBy: { nombre: "asc" },
  });
  return siembras.map((s) => ({
    siembraId: s.id,
    campaniaId: s.campaniaId,
    nombre: `${s.lote.campo.nombre} · ${s.lote.nombre} · ${s.cultivo.nombre}`,
    hectareas: s.superficieSembrada.toString(),
    toneladas: s.cosechas.reduce((a, c) => a.add(c.toneladas.toString()), new Decimal(0)).toString(),
  }));
}

/** FB-275: cultivos sembrados en un ciclo (para elegir entre cuáles se reparte). */
export async function cultivosDelCiclo(ciclo: string) {
  const ss = await prisma.siembra.findMany({ where: { activo: true, campania: { OR: [{ ciclo }, { ciclo: null, nombre: { contains: ciclo } }] } }, select: { cultivo: { select: { id: true, nombre: true } } }, distinct: ["cultivoId"] });
  return ss.map((x) => x.cultivo).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/**
 * FB-275: razón social propuesta: la del contrato agrícola (o de campo entero) de los campos donde se reparte, si es
 * una sola; si no, la predeterminada. Se puede cambiar a mano.
 */
export async function razonSocialSugerida(sel: { ciclo?: string | null; cultivoIds?: number[] }, campoId: number | null): Promise<number | null> {
  const campoIds = campoId ? [campoId] : [...new Set((await prisma.siembra.findMany({ where: { activo: true, campania: { OR: [{ ciclo: sel.ciclo ?? "" }, { ciclo: null, nombre: { contains: sel.ciclo ?? "" } }] }, ...(sel.cultivoIds?.length ? { cultivoId: { in: sel.cultivoIds } } : {}) }, select: { lote: { select: { campoId: true } } } })).map((x) => x.lote.campoId))];
  if (!campoIds.length) return null;
  const ks = await prisma.contratoArrendamiento.findMany({ where: { campoId: { in: campoIds }, activo: true, uso: { in: ["AGRICOLA", "TODOS"] } }, select: { razonSocialId: true } });
  const ids = [...new Set(ks.map((k) => k.razonSocialId))];
  return ids.length === 1 ? ids[0] : null;
}

const seleccion = (x: EntradaGasto) => ({ ciclo: x.ciclo?.trim() || null, cultivoIds: (x.cultivoIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0), campaniaId: ent(x.campaniaId) });

/**
 * FB-274: el importe en pesos (lo que se reparte). En dólares: importe × cotización (la cargada o el dólar divisa venta
 * del día del gasto, o el último anterior).
 */
export async function importeEnPesos(x: EntradaGasto) {
  const orig = parsearNumero(x.importe);
  if (!orig || orig === "NaN" || Number(orig) <= 0) throw new Error("Importe inválido");
  const moneda = x.moneda === "USD" ? "USD" : "ARS";
  const c = parsearNumero(x.cotizacion ?? "");
  if (c === "NaN" || (c && Number(c) < 0)) throw new Error("Cotización inválida");
  let cot = c && Number(c) > 0 ? new Decimal(c) : null;
  // FB-437: con fecha de pago, el dólar es el último hasta hoy (o hasta la fecha de pago, si ya pasó): provisorio
  const hasta = moneda === "USD" && /^\d{4}-\d{2}-\d{2}$/.test(x.cotizacionHasta ?? "") ? new Date(`${x.cotizacionHasta}T00:00:00Z`) : null;
  if (hasta && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && hasta < new Date(`${x.fecha}T00:00:00Z`)) throw new Error("La fecha de pago no puede ser anterior a la del gasto");
  if (hasta) cot = dolarHasta(await cargarTabla(["DOLAR_DIVISA"]), hasta);
  else if (!cot && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) cot = (await cargarTabla(["DOLAR_DIVISA"])).al("DOLAR_DIVISA", new Date(`${x.fecha}T00:00:00Z`))?.valor ?? null;
  if (moneda === "USD" && !cot) throw new Error("No hay dólar divisa cargado a la fecha del gasto: cargá la cotización");
  const ars = moneda === "USD" ? new Decimal(orig).mul(cot!).toDecimalPlaces(2) : new Decimal(orig);
  return { importe: ars.toString(), moneda, importeOriginal: orig, cotizacion: cot?.toString() ?? null, importeUsd: moneda === "USD" ? orig : cot ? new Decimal(orig).div(cot).toDecimalPlaces(2).toString() : null, cotizacionHasta: hasta };
}

/** FB-437: dólar divisa venta del día de pago o, si todavía no llegó, el último hasta hoy. */
function dolarHasta(tabla: Awaited<ReturnType<typeof cargarTabla>>, hasta: Date, hoy = new Date()) {
  const h = new Date(`${hoy.toISOString().slice(0, 10)}T00:00:00Z`);
  return tabla.al("DOLAR_DIVISA", hasta < h ? hasta : h)?.valor ?? null;
}

/**
 * FB-437: actualiza el dólar de los gastos en dólares con fecha de pago: hasta ese día, con el último dólar divisa venta
 * (el día de pago queda fijo; se sigue revisando una semana más por si la cotización de ese día llega tarde). Vuelve a
 * pasar a pesos el importe y el reparto (las mismas proporciones). Devuelve cuántos cambió.
 */
export async function actualizarCotizacionGastos(hoy = new Date()) {
  const desde = new Date(new Date(`${hoy.toISOString().slice(0, 10)}T00:00:00Z`).getTime() - 7 * 86400000);
  const gs = await prisma.gastoAgricola.findMany({ where: { anulado: false, moneda: "USD", cotizacionHasta: { gte: desde } }, include: { distribucion: { orderBy: { id: "asc" } } } });
  if (!gs.length) return 0;
  const tabla = await cargarTabla(["DOLAR_DIVISA"]);
  let n = 0;
  for (const g of gs) {
    const cot = dolarHasta(tabla, g.cotizacionHasta!, hoy);
    if (!cot || !g.importeOriginal || (g.cotizacion && cot.eq(g.cotizacion.toString()))) continue;
    const total = new Decimal(g.importeOriginal.toString()).mul(cot).toDecimalPlaces(2);
    const antes = new Decimal(g.importe.toString());
    // El reparto, en las mismas proporciones; el redondeo, al último
    let resto = total;
    const partes = g.distribucion.map((d, i) => {
      const v = i === g.distribucion.length - 1 ? resto : (antes.gt(0) ? new Decimal(d.importe.toString()).mul(total).div(antes) : new Decimal(0)).toDecimalPlaces(2);
      resto = resto.sub(v);
      return { id: d.id, importe: v };
    });
    await prisma.$transaction(async (tx) => {
      await tx.gastoAgricola.update({ where: { id: g.id }, data: { cotizacion: cot.toString(), importe: total.toString() } });
      for (const p of partes) await tx.gastoDistribucion.update({ where: { id: p.id }, data: { importe: p.importe.toString() } });
      await auditar({ usuarioId: null, operacion: "EDITAR", modulo: "gastos_agricolas", registroId: g.id, antes: { cotizacion: g.cotizacion, importe: g.importe }, despues: { cotizacion: cot.toString(), importe: total.toString(), motivo: "Dólar actualizado hasta la fecha de pago" } }, tx);
    });
    n++;
  }
  return n;
}

export async function calcularDistribucion(x: EntradaGasto) {
  const sel = seleccion(x);
  if (!sel.ciclo && !sel.campaniaId) throw new Error("Elegí la campaña");
  if (sel.ciclo && !/^\d{4}\/\d{4}$/.test(sel.ciclo)) throw new Error("Campaña inválida");
  const imp = (await importeEnPesos(x)).importe;
  const todas = await basesDistribucion(sel, ent(x.campoId));
  let bases: (BaseProrrateo & { nombre: string; campaniaId: number })[];
  if (x.metodo === "DIRECTO") {
    const s = todas.find((b) => b.siembraId === ent(x.siembraId));
    if (!s) throw new Error("Elegí la siembra a la que corresponde el gasto directo");
    bases = [s];
  } else if (x.metodo === "PORCENTAJE" || x.metodo === "MANUAL") {
    bases = todas
      .filter((b) => (x.valores?.[b.siembraId] ?? "").trim() !== "")
      .map((b) => {
        const v = parsearNumero(x.valores![b.siembraId]);
        if (!v || v === "NaN") throw new Error(`Valor inválido para ${b.nombre}`);
        return { ...b, porcentaje: v, importe: v };
      });
  } else bases = todas;
  const reparto = prorratear(imp, x.metodo, bases);
  return { importe: imp, reparto: reparto.map((r) => ({ ...r, nombre: bases.find((b) => b.siembraId === r.siembraId)!.nombre, campaniaId: bases.find((b) => b.siembraId === r.siembraId)!.campaniaId })) };
}

/** txExterna (FB-496): para crearlo dentro de otra transacción (el movimiento interno de stock). */
export async function crearGasto(x: EntradaGasto, usuarioId: number, txExterna?: Tx): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) throw new Error("Fecha obligatoria");
    if (!x.descripcion.trim()) throw new Error("La descripción es obligatoria");
    if (!["DIRECTO", "INDIRECTO", "GENERAL"].includes(x.clase)) throw new Error("Clase de gasto inválida");
    const categoriaId = ent(x.categoriaId);
    if (!categoriaId || !(await prisma.categoriaGasto.findFirst({ where: { id: categoriaId, activo: true } }))) throw new Error("Categoría inválida");
    const razonSocialId = ent(x.razonSocialId);
    if (razonSocialId && !(await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } }))) throw new Error("Razón social inválida");
    const { importe, reparto } = await calcularDistribucion(x);
    const mon = await importeEnPesos(x);
    const sel = seleccion(x);
    if (!reparto.length) throw new Error("No hay siembras de esos cultivos en la campaña para repartir el gasto");
    // FB-275: el ciclo (de la campaña legado si vino así) y la campaña solo si todas las siembras son de una
    const campanias = [...new Set(reparto.map((r) => r.campaniaId))];
    const ciclo = sel.ciclo ?? (await prisma.campania.findUnique({ where: { id: sel.campaniaId! } }))?.ciclo ?? null;
    const hacer = async (tx: Tx) => {
      const g = await tx.gastoAgricola.create({
        data: {
          fecha: new Date(`${x.fecha}T00:00:00Z`), campaniaId: sel.campaniaId ?? (campanias.length === 1 ? campanias[0] : null), ciclo, cultivoIds: sel.cultivoIds.length ? sel.cultivoIds : undefined, categoriaId, descripcion: x.descripcion.trim().slice(0, 300),
          proveedorId: ent(x.proveedorId), importe, moneda: mon.moneda, importeOriginal: mon.importeOriginal, cotizacion: mon.cotizacion, importeUsd: mon.importeUsd, cotizacionHasta: mon.cotizacionHasta, clase: x.clase, metodo: x.metodo, campoId: ent(x.campoId), razonSocialId, usuarioId, esDemo: x.esDemo ?? false,
          distribucion: { create: reparto.map((r) => ({ siembraId: r.siembraId, porcentaje: r.porcentaje.toString(), importe: r.importe.toString() })) },
        },
      });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos_agricolas", registroId: g.id, despues: { ...g, distribucion: reparto.map((r) => ({ siembra: r.nombre, importe: r.importe.toString() })) } }, tx);
      return g.id;
    };
    const id = txExterna ? await hacer(txExterna) : await prisma.$transaction(hacer);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function anularGastoAgricola(id: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const g = await tx.gastoAgricola.findUniqueOrThrow({ where: { id } });
    if (g.anulado) return;
    await tx.gastoAgricola.update({ where: { id }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "gastos_agricolas", registroId: id, antes: { anulado: false }, despues: { anulado: true } }, tx);
  });
}
