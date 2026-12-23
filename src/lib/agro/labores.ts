import { randomUUID } from "node:crypto";
// Labores: consumen insumos del stock (el costo sale del stock, nunca se carga a mano otra vez).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { consumirTx, devolverTx, loteDeFormulario } from "./stock";
import { unidadDe } from "./importarInsumos";
import { cargarTabla } from "../cotizaciones";

export interface LineaInsumo {
  articuloId: string;
  depositoId: string;
  cantidad?: string;
  dosisHa?: string; // alternativa: dosis por hectárea × hectáreas
  lote?: string; // FB-320: lote del que sale (SIN_LOTE = sin lote; vacío = el único que haya)
}

export interface EntradaLabor {
  fecha: string;
  campaniaId: string;
  campoId?: string; // FB-264: obligatorio (si no viene, se toma el del lote)
  loteId?: string; // opcional: sin lote, la labor es del campo entero
  siembraId?: string;
  tipoLaborId: string;
  equipoId?: string;
  operador?: string;
  /** FB-471: N° del remito del tercero (contratista / proveedor) */
  remitoTercero?: string;
  contratistaId?: string;
  hectareas: string;
  horas?: string;
  costoServicio?: string;
  /** FB-270: servicio por valor/ha, en pesos o dólares, con la fecha de compra (para el dólar divisa) */
  precioHa?: string;
  monedaPrecio?: string;
  fechaPrecio?: string;
  /** FB-272: servicio PROPIO (el costo queda pendiente) o de TERCERO (contratista, valor/ha, moneda y cotización) */
  servicio?: string;
  /** FB-272: cotización del dólar divisa usada (si no viene, la del día de la labor) */
  cotizacion?: string;
  combustibleLitros?: string;
  observaciones?: string;
  insumos: LineaInsumo[];
  /** FB-268: insumos cargados a mano, con su importe (no descuentan stock) */
  insumosManuales?: InsumoManual[];
  esDemo?: boolean;
  /** FB-342: parte de una labor repartida en varios campos / lotes */
  grupo?: string;
}

/** FB-268/271: insumo cargado a mano: valor por ha o total, en pesos o dólares, con la fecha de compra (dólar divisa) */
export interface InsumoManual { descripcion: string; categoria: string; cantidad?: string; unidad?: string; valor?: string; modo?: string; fechaCompra?: string; importe?: string; nuevoArticulo?: boolean }
export const MODOS_INSUMO_MANUAL: Record<string, string> = { USD_HA: "US$/ha", ARS_HA: "$/ha", USD: "US$ total", ARS: "$ total", USD_U: "US$ por unidad", ARS_U: "$ por unidad" };
export const CATEGORIAS_INSUMO_MANUAL: Record<string, string> = { SEMILLA: "Semilla", FERTILIZANTE: "Fertilizante", HERBICIDA: "Herbicida / fitosanitario", OTRO: "Otro" };
type Errores = Record<string, string>;
const num = (v: string | undefined) => {
  const p = parsearNumero(v ?? "");
  return p === null ? null : p === "NaN" ? NaN : Number(p);
};
const ent = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v) : null);

/**
 * Registra una labor. FB-343: con `editarId` corrige esa labor en el lugar (sin anularla): devuelve sus insumos al stock,
 * borra los cargados a mano y vuelve a aplicar todo con los datos nuevos, en una sola transacción.
 */
export async function crearLabor(x: EntradaLabor, usuarioId: number, txExterna?: Tx, editarId?: number): Promise<{ ok: true; id: number } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) e.fecha = "Fecha obligatoria";
  const campaniaId = ent(x.campaniaId), tipoLaborId = ent(x.tipoLaborId);
  let loteId = ent(x.loteId), campoId = ent(x.campoId);
  if (!campaniaId) e.campaniaId = "Obligatorio";
  if (!campoId && !loteId) e.campoId = "Obligatorio";
  if (!tipoLaborId) e.tipoLaborId = "Obligatorio";
  const ha = num(x.hectareas);
  if (ha === null || Number.isNaN(ha) || ha <= 0) e.hectareas = "Hectáreas inválidas";
  const horas = num(x.horas), costo = num(x.costoServicio), litros = num(x.combustibleLitros);
  if (Number.isNaN(horas) || (horas ?? 0) < 0) e.horas = "Inválido";
  if (Number.isNaN(costo) || (costo ?? 0) < 0) e.costoServicio = "Inválido";
  if (Number.isNaN(litros) || (litros ?? 0) < 0) e.combustibleLitros = "Inválido";
  // FB-270/272: servicio de tercero: valor por ha (pesos o dólares) × ha, con la cotización del dólar divisa (la cargada o
  // la del día de la labor). Servicio propio: el costo queda pendiente (sin contratista ni importe).
  const servicio = x.servicio === "PROPIO" ? "PROPIO" : x.servicio === "TERCERO" ? "TERCERO" : null;
  if (servicio === "TERCERO" && !ent(x.contratistaId)) e.contratistaId = "Elegí el contratista";
  const precioHa = servicio === "PROPIO" ? null : num(x.precioHa);
  const monedaPrecio = x.monedaPrecio === "USD" ? "USD" : "ARS";
  const fechaPrecio = x.fechaPrecio?.trim() || x.fecha;
  const cotizacion = num(x.cotizacion);
  let valorHa: { precioHa: string; monedaPrecio: string; fechaPrecio: Date; dolarPrecio: string; costoServicio: string; costoServicioUsd: string } | null = null;
  if (Number.isNaN(precioHa) || (precioHa ?? 0) < 0) e.precioHa = "Inválido";
  // FB-367: de tercero, el valor por ha no es obligatorio (si no se tiene, queda pendiente y se carga después)
  else if (Number.isNaN(cotizacion) || (cotizacion ?? 0) < 0) e.cotizacion = "Cotización inválida";
  else if (precioHa) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaPrecio)) e.fechaPrecio = "Fecha inválida";
    else if (ha && !Number.isNaN(ha)) {
      const f = new Date(`${fechaPrecio}T00:00:00Z`);
      const dol = cotizacion ? new Decimal(cotizacion) : (await cargarTabla(["DOLAR_DIVISA"])).al("DOLAR_DIVISA", f)?.valor ?? null;
      if (!dol) e[x.servicio ? "cotizacion" : "fechaPrecio"] = "No hay dólar divisa cargado a esa fecha: cargá la cotización";
      else {
        const total = new Decimal(precioHa).mul(ha);
        const ars = monedaPrecio === "USD" ? total.mul(dol) : total;
        const usd = monedaPrecio === "USD" ? total : total.div(dol);
        valorHa = { precioHa: String(precioHa), monedaPrecio, fechaPrecio: f, dolarPrecio: dol.toString(), costoServicio: ars.toDecimalPlaces(2).toString(), costoServicioUsd: usd.toDecimalPlaces(2).toString() };
      }
    }
  }
  const lineas: { articuloId: number; depositoId: number; cantidad: string; lote?: string }[] = [];
  x.insumos.forEach((l, i) => {
    if (!l.articuloId && !l.cantidad && !l.dosisHa) return;
    const art = ent(l.articuloId), dep = ent(l.depositoId);
    let cant = num(l.cantidad);
    const dosis = num(l.dosisHa);
    if ((cant === null || Number.isNaN(cant)) && dosis !== null && !Number.isNaN(dosis) && ha) cant = Number(new Decimal(dosis).mul(ha).toDecimalPlaces(3));
    if (!art || !dep || cant === null || Number.isNaN(cant) || cant <= 0) e[`insumo${i}`] = "Completá insumo, depósito y cantidad (o dosis por ha)";
    else lineas.push({ articuloId: art, depositoId: dep, cantidad: String(cant), lote: loteDeFormulario(l.lote) }); // FB-320
  });
  type Manual = { descripcion: string; categoria: string; cantidad: string | null; unidad: string | null; importe: string; valor: string; moneda: string; porHa: boolean; fechaCompra: Date | null; dolar: string | null; importeUsd: string | null };
  const manuales: Manual[] = [];
  const nuevos: { nombre: string; categoria: string; unidad: string; precio: string | null; moneda: string }[] = [];
  let tablaDivisa: Awaited<ReturnType<typeof cargarTabla>> | null = null;
  const divisa = async (f: Date) => (tablaDivisa ??= await cargarTabla(["DOLAR_DIVISA"])).al("DOLAR_DIVISA", f);
  for (const [i, l] of (x.insumosManuales ?? []).entries()) {
    const valorTxt = l.valor ?? l.importe ?? "";
    if (!l.descripcion?.trim() && !valorTxt.trim() && !l.cantidad?.trim()) continue;
    const val = num(valorTxt), cant = num(l.cantidad);
    const modo = MODOS_INSUMO_MANUAL[l.modo ?? ""] ? l.modo! : "ARS";
    const porHa = modo.endsWith("_HA"), porUnidad = modo.endsWith("_U"), moneda = modo.startsWith("USD") ? "USD" : "ARS";
    const fc = l.fechaCompra?.trim() || x.fecha;
    if (!l.descripcion?.trim()) { e[`manual${i}`] = "Escribí qué insumo es"; continue; }
    if (val === null || Number.isNaN(val) || val <= 0) { e[`manual${i}`] = "Cargá el valor"; continue; }
    if (Number.isNaN(cant) || (cant ?? 0) < 0) { e[`manual${i}`] = "Cantidad inválida"; continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fc)) { e[`manual${i}`] = "Fecha de compra inválida"; continue; }
    if (porHa && (!ha || Number.isNaN(ha))) continue; // ya marcado en hectáreas
    if (porUnidad && !cant) { e[`manual${i}`] = "Cargá la cantidad"; continue; }
    const fecha = new Date(`${fc}T00:00:00Z`);
    const dol = await divisa(fecha);
    if (moneda === "USD" && !dol) { e[`manual${i}`] = `No hay dólar divisa cargado a la fecha de compra (${fc.split("-").reverse().join("/")}): cargalo en Cotizaciones`; continue; }
    const total = new Decimal(val).mul(porHa ? ha! : porUnidad ? cant! : 1); // FB-272: por unidad = cantidad × valor
    const ars = moneda === "USD" ? total.mul(dol!.valor) : total;
    const usd = moneda === "USD" ? total : dol ? total.div(dol.valor) : null;
    // FB-328: un insumo escrito a mano que no está cargado se puede guardar como artículo (con su valor de lista)
    if (l.nuevoArticulo) nuevos.push({ nombre: l.descripcion.trim().replace(/\s+/g, " ").slice(0, 120), categoria: CATEGORIAS_INSUMO_MANUAL[l.categoria] ? l.categoria : "OTRO", unidad: unidadDe(l.unidad ?? "") ?? "UNIDAD", precio: porUnidad ? String(val) : null, moneda });
    manuales.push({
      descripcion: l.descripcion.trim().slice(0, 200), categoria: CATEGORIAS_INSUMO_MANUAL[l.categoria] ? l.categoria : "OTRO", cantidad: cant === null ? null : String(cant), unidad: l.unidad?.trim().slice(0, 20) || null,
      importe: ars.toDecimalPlaces(2).toString(), valor: String(val), moneda, porHa, fechaCompra: fecha, dolar: dol ? dol.valor.toString() : null, importeUsd: usd ? usd.toDecimalPlaces(2).toString() : null,
    });
  }
  if (Object.keys(e).length) return { ok: false, errores: e };

  try {
    // FB-342: dentro de una labor repartida, todas las partes van en la misma transacción
    const enTx = <T,>(fn: (tx: Tx) => Promise<T>) => (txExterna ? fn(txExterna) : prisma.$transaction(fn));
    const id = await enTx(async (tx) => {
      // FB-264: campo obligatorio, lote opcional (si se elige, tiene que ser de ese campo)
      if (loteId) {
        const lote = await tx.lote.findFirst({ where: { id: loteId, activo: true } });
        if (!lote) throw new Error("Lote inválido");
        if (campoId && lote.campoId !== campoId) throw new Error("El lote no es de ese campo");
        campoId = lote.campoId;
      }
      if (!(await tx.campo.findFirst({ where: { id: campoId!, activo: true } }))) throw new Error("Campo inválido");
      const campania = await tx.campania.findFirst({ where: { id: campaniaId!, activo: true } });
      if (!campania) throw new Error("Campaña inválida");
      let siembraId = ent(x.siembraId);
      // FB-267: el cultivo va con la campaña: con lote y sin siembra elegida, la de ese lote en la campaña (si hay una sola)
      if (!siembraId && loteId && campania.cultivoId) {
        const ss = await tx.siembra.findMany({ where: { loteId, campaniaId: campaniaId!, activo: true }, select: { id: true } });
        if (ss.length === 1) siembraId = ss[0].id;
      }
      if (siembraId) {
        const s = await tx.siembra.findFirst({ where: { id: siembraId, campaniaId: campaniaId!, ...(loteId ? { loteId } : { lote: { campoId: campoId! } }) } });
        if (!s) throw new Error(`La siembra no corresponde al ${loteId ? "lote" : "campo"} y campaña elegidos`);
        loteId = s.loteId; // el cultivo es de un lote: la labor queda en ese lote
      }
      const fecha = new Date(`${x.fecha}T00:00:00Z`);
      // FB-343: corrección: lo anterior vuelve al stock (a su lote) y los movimientos viejos quedan en el historial del stock
      // como «corrección de labor», sin contar más en la labor
      let antes: Record<string, unknown> | null = null;
      if (editarId) {
        const l = await tx.labor.findUnique({ where: { id: editarId }, include: { consumos: true, insumosManuales: true } });
        if (!l) throw new Error("La labor no existe");
        if (l.anulada) throw new Error("La labor está anulada: no se puede modificar");
        antes = l;
        const motivo = `Corrección de labor #${editarId}`;
        const devueltos: number[] = [];
        for (const m of l.consumos.filter((c) => c.tipo === "CONSUMO")) devueltos.push((await devolverTx(tx, m.id, usuarioId, motivo)).id);
        const viejos = [...l.consumos.map((c) => c.id), ...devueltos];
        if (viejos.length) await tx.movimientoStock.updateMany({ where: { id: { in: viejos } }, data: { laborId: null, observaciones: motivo } });
        await tx.insumoManualLabor.deleteMany({ where: { laborId: editarId } });
      }
      const datos = {
          fecha, campaniaId: campaniaId!, campoId: campoId!, loteId, siembraId, tipoLaborId: tipoLaborId!, equipoId: ent(x.equipoId), operador: x.operador?.trim() || null, remitoTercero: x.remitoTercero?.trim().slice(0, 40) || null,
          contratistaId: servicio === "PROPIO" ? null : ent(x.contratistaId), hectareas: String(ha), horas: horas === null ? null : String(horas), costoServicio: valorHa?.costoServicio ?? (servicio === "PROPIO" ? "0" : String(costo ?? 0)),
          ...(valorHa ? { precioHa: valorHa.precioHa, monedaPrecio: valorHa.monedaPrecio, fechaPrecio: valorHa.fechaPrecio, dolarPrecio: valorHa.dolarPrecio, costoServicioUsd: valorHa.costoServicioUsd } : {}),
          combustibleLitros: litros === null ? null : String(litros), observaciones: x.observaciones?.trim() || null,
      };
      const vacioHa = { precioHa: null, monedaPrecio: null, fechaPrecio: null, dolarPrecio: null, costoServicioUsd: null };
      const labor = editarId
        ? await tx.labor.update({ where: { id: editarId }, data: { ...vacioHa, ...datos } })
        : await tx.labor.create({ data: { ...datos, usuarioId, esDemo: x.esDemo ?? false, grupo: x.grupo ?? null } });
      let costoInsumos = new Decimal(0);
      for (const l of lineas) {
        const m = await consumirTx(tx, { ...l, fecha, laborId: labor.id, esDemo: x.esDemo }, usuarioId);
        costoInsumos = costoInsumos.add(m.costoTotal.toString());
      }
      // FB-268: los cargados a mano suman al costo de insumos (sin tocar el stock)
      if (manuales.length) await tx.insumoManualLabor.createMany({ data: manuales.map((m) => ({ ...m, laborId: labor.id })) });
      for (const a of nuevos) {
        if (await tx.articulo.findFirst({ where: { nombre: { equals: a.nombre, mode: "insensitive" } } })) continue;
        const art = await tx.articulo.create({ data: { tipo: "INSUMO_AGRO", nombre: a.nombre, categoria: a.categoria, unidad: a.unidad, ...(a.precio ? { precioCosto: a.precio, monedaPrecio: a.moneda } : {}) } });
        await auditar({ usuarioId, operacion: "CREAR", modulo: "insumos", registroId: art.id, despues: { ...art, origen: `Labor #${labor.id} (insumo manual)` } }, tx);
      }
      for (const m of manuales) costoInsumos = costoInsumos.add(m.importe);
      const total = costoInsumos.add(valorHa?.costoServicio ?? (servicio === "PROPIO" ? 0 : costo ?? 0));
      await tx.labor.update({ where: { id: labor.id }, data: { costoInsumos: costoInsumos.toString(), costoTotal: total.toString() } });
      await auditar({ usuarioId, operacion: editarId ? "EDITAR" : "CREAR", modulo: "labores", registroId: labor.id, ...(antes ? { antes } : {}), despues: { ...labor, costoInsumos: costoInsumos.toString(), insumos: lineas, insumosManuales: manuales } }, tx);
      return labor.id;
    });
    return { ok: true, id };
  } catch (err) {
    if (txExterna) throw err; // la labor repartida deshace todas las partes
    return { ok: false, errores: { _: (err as Error).message } };
  }
}

export interface ParteLabor { campoId?: string; loteId?: string; siembraId?: string; hectareas?: string }

/**
 * FB-342: una labor cargada junta para varios campos / lotes (ej. insumos que van a dos campos vecinos): se registra una
 * labor por parte, en la misma transacción y unidas por un grupo. Lo que se carga en total (cantidades de insumos,
 * insumos manuales en total o por unidad, costo del servicio en total, horas y litros de combustible) se reparte en
 * proporción a las hectáreas de cada parte; lo que va por hectárea (dosis, valor por ha) se aplica a las ha de cada una.
 */
/** Entradas de cada parte de una labor repartida (lo total se reparte por ha; lo por ha va igual). */
function planRepartida(x: EntradaLabor, partes: ParteLabor[], grupo: string): { ok: true; entradas: EntradaLabor[] } | { ok: false; errores: Errores } {
  const filas = partes.filter((p) => p.campoId || p.loteId || p.hectareas);
  if (filas.length < 2) return { ok: false, errores: { _: "Para repartir la labor cargá al menos dos campos / lotes" } };
  const e: Errores = {};
  const has = filas.map((p, i) => { const h = num(p.hectareas); if (h === null || Number.isNaN(h) || h <= 0) e[`parte${i}`] = "Hectáreas inválidas"; if (!p.campoId && !p.loteId) e[`parte${i}`] = "Elegí el campo"; return h ?? 0; });
  if (Object.keys(e).length) return { ok: false, errores: { ...e, _: "Revisá los campos / lotes de la labor" } };
  const totalHa = has.reduce((a, h) => a + h, 0);
  // Reparto proporcional a las ha (3 decimales; la última parte se lleva el redondeo para que sume justo el total)
  const repartir = (v: string | undefined): string[] => {
    const t = num(v);
    if (t === null || Number.isNaN(t)) return filas.map(() => v ?? "");
    const total = new Decimal(t);
    const partesV = has.map((h) => total.mul(h).div(totalHa).toDecimalPlaces(3));
    partesV[partesV.length - 1] = total.sub(partesV.slice(0, -1).reduce((a, b) => a.add(b), new Decimal(0)));
    return partesV.map((d) => d.toString().replace(".", ","));
  };
  const cantInsumo = x.insumos.map((l) => repartir(l.cantidad));
  const manuales = (x.insumosManuales ?? []).map((m) => {
    const modo = m.modo ?? "ARS";
    // Por unidad: se reparte la cantidad; en total: el importe; por ha: va igual (se multiplica por las ha de cada parte)
    return { cant: modo.endsWith("_U") ? repartir(m.cantidad) : modo.endsWith("_HA") ? filas.map(() => m.cantidad ?? "") : repartir(m.cantidad), valor: !modo.endsWith("_U") && !modo.endsWith("_HA") ? repartir(m.valor ?? m.importe) : filas.map(() => m.valor ?? m.importe ?? "") };
  });
  const costo = repartir(x.costoServicio), horas = repartir(x.horas), litros = repartir(x.combustibleLitros);
  return { ok: true, entradas: filas.map((p, i) => ({
    ...x, campoId: p.campoId, loteId: p.loteId, siembraId: p.siembraId, hectareas: String(has[i]).replace(".", ","), grupo,
    costoServicio: costo[i], horas: horas[i], combustibleLitros: litros[i],
    insumos: x.insumos.map((l, k) => ({ ...l, cantidad: l.cantidad ? cantInsumo[k][i] : l.cantidad })),
    insumosManuales: (x.insumosManuales ?? []).map((m, k) => ({ ...m, cantidad: manuales[k].cant[i], valor: manuales[k].valor[i], importe: undefined })),
  })) };
}

const errorDeParte = (err: unknown): { ok: false; errores: Errores } => {
  const x2 = err as Error & { parte?: number; errores?: Errores };
  if (x2.errores) return { ok: false, errores: { ...x2.errores, _: `Parte ${x2.parte! + 1}: ${Object.values(x2.errores)[0]}` } };
  return { ok: false, errores: { _: x2.message } };
};

export async function crearLaborRepartida(x: EntradaLabor, partes: ParteLabor[], usuarioId: number): Promise<{ ok: true; ids: number[] } | { ok: false; errores: Errores }> {
  const plan = planRepartida(x, partes, randomUUID());
  if (!plan.ok) return plan;
  try {
    const ids = await prisma.$transaction(async (tx) => {
      const ids: number[] = [];
      for (const [i, en] of plan.entradas.entries()) {
        const r = await crearLabor(en, usuarioId, tx);
        if (!r.ok) throw Object.assign(new Error("parte"), { parte: i, errores: r.errores });
        ids.push(r.id);
      }
      return ids;
    }, { timeout: 120000 });
    return { ok: true, ids };
  } catch (err) {
    return errorDeParte(err);
  }
}

/**
 * FB-366: modificar de una sola vez una labor repartida en varios campos / lotes. Primero vuelve al stock todo lo que
 * consumieron las partes (así alcanza aunque se cambien cantidades entre lotes) y después aplica los datos nuevos: las
 * partes que siguen se corrigen en el lugar, las que se quitaron quedan anuladas y las nuevas se agregan al mismo grupo.
 */
export async function editarLaborRepartida(grupo: string, x: EntradaLabor, partes: ParteLabor[], usuarioId: number): Promise<{ ok: true; ids: number[] } | { ok: false; errores: Errores }> {
  const plan = planRepartida(x, partes, grupo);
  if (!plan.ok) return plan;
  try {
    const ids = await prisma.$transaction(async (tx) => {
      const viejas = await tx.labor.findMany({ where: { grupo, anulada: false }, orderBy: { id: "asc" }, include: { consumos: true } });
      if (!viejas.length) throw new Error("La labor no existe o está anulada");
      const motivo = "Corrección de labor repartida";
      for (const l of viejas) {
        const devueltos: number[] = [];
        for (const m of l.consumos.filter((c) => c.tipo === "CONSUMO")) devueltos.push((await devolverTx(tx, m.id, usuarioId, `${motivo} #${l.id}`)).id);
        const ids = [...l.consumos.map((c) => c.id), ...devueltos];
        if (ids.length) await tx.movimientoStock.updateMany({ where: { id: { in: ids } }, data: { laborId: null, observaciones: `${motivo} #${l.id}` } });
      }
      const out: number[] = [];
      for (const [i, en] of plan.entradas.entries()) {
        const r = await crearLabor(en, usuarioId, tx, viejas[i]?.id);
        if (!r.ok) throw Object.assign(new Error("parte"), { parte: i, errores: r.errores });
        out.push(r.id);
      }
      for (const l of viejas.slice(plan.entradas.length)) {
        await tx.insumoManualLabor.deleteMany({ where: { laborId: l.id } });
        await tx.labor.update({ where: { id: l.id }, data: { anulada: true, observaciones: [l.observaciones, "ANULADA: se quitó de la labor repartida"].filter(Boolean).join(" · ") } });
        await auditar({ usuarioId, operacion: "ANULAR", modulo: "labores", registroId: l.id, despues: { anulada: true, motivo: "se quitó de la labor repartida" } }, tx);
      }
      return out;
    }, { timeout: 120000 });
    return { ok: true, ids };
  } catch (err) {
    return errorDeParte(err);
  }
}

/** Anular una labor devuelve sus insumos al stock al mismo costo; la labor queda registrada como anulada.
 *  FB-366: si es parte de una labor repartida, se anula la labor entera (todas sus partes). */
export async function anularLabor(id: number, usuarioId: number, motivo: string) {
  await prisma.$transaction(async (tx) => {
    const l0 = await tx.labor.findUniqueOrThrow({ where: { id } });
    if (l0.anulada) throw new Error("La labor ya está anulada");
    const partes = l0.grupo ? await tx.labor.findMany({ where: { grupo: l0.grupo, anulada: false }, select: { id: true } }) : [{ id }];
    for (const { id } of partes) await anularUna(tx, id, usuarioId, motivo);
  });
}

async function anularUna(tx: Tx, id: number, usuarioId: number, motivo: string) {
    const l = await tx.labor.findUniqueOrThrow({ where: { id }, include: { consumos: true } });
    for (const m of l.consumos.filter((c) => c.tipo === "CONSUMO")) await devolverTx(tx, m.id, usuarioId, `Anulación de labor #${id}: ${motivo}`);
    await tx.labor.update({ where: { id }, data: { anulada: true, observaciones: [l.observaciones, `ANULADA: ${motivo}`].filter(Boolean).join(" · ") } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "labores", registroId: id, antes: { anulada: false }, despues: { anulada: true, motivo } }, tx);
}
