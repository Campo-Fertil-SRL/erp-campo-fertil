// FB-247: stock de hacienda por campo y categoría.
// - Base: el stock inicial (lo carga la oficina) o el último conteo del encargado.
// - Desde ahí se calcula: + nacidos (sin categoría hasta el próximo conteo), − muertos, − faltantes (por categoría),
//   + compras, − ventas, ± traslados entre campos (los carga la oficina; el encargado puede avisar el traslado).
// - Cuando el encargado cuenta, se compara el TOTAL contado con el total calculado: que pasen animales de una
//   categoría a otra (vaquillita → vaquilla) está bien; si el total no da, queda una diferencia y una alerta hasta que
//   la oficina la marque como revisada. El conteo pasa a ser la nueva base.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { CATEGORIAS_HACIENDA, type Detalle } from "./haciendaCategorias";
import { diaUtc, hoyAr } from "./partesHacienda";

export type Categoria = (typeof CATEGORIAS_HACIENDA)[number];
/** Cantidades por categoría; «NACIDOS» son los nacidos todavía sin clasificar (hasta el próximo conteo). */
export type Stock = Partial<Record<Categoria | "NACIDOS", number>>;
export const TIPOS_MOV = { STOCK_INICIAL: "Stock inicial", COMPRA: "Compra", VENTA: "Venta", TRASLADO: "Traslado a otro campo o a un tercero" } as const;
export type TipoMov = keyof typeof TIPOS_MOV;

export const totalStock = (s: Stock) => Object.values(s).reduce((a, x) => a + (x ?? 0), 0);
const sumar = (s: Stock, c: Stock | Record<string, number> | null | undefined, signo: 1 | -1) => {
  for (const [k, v] of Object.entries(c ?? {})) if (v) (s as Record<string, number>)[k] = ((s as Record<string, number>)[k] ?? 0) + signo * v;
};
const fIso = (d: Date) => d.toISOString().slice(0, 10);

export interface PasoStock {
  fecha: string; que: string; detalle: string; cambio: number | null;
  /** Stock calculado después del paso */ stock: Stock; total: number;
  /** Solo en los conteos */ contado?: number; esperado?: number; diferencia?: number; parteId?: number; revisado?: boolean;
  movimientoId?: number; anulado?: boolean;
  /** Antes del stock inicial (o del primer conteo) no hay stock calculado */ sinBase?: boolean;
}

/** Evolución del stock de un campo (cada movimiento, parte y conteo), del más viejo al más nuevo. */
export async function evolucionStock(campoId: number, hasta = hoyAr()) {
  const fin = diaUtc(hasta);
  const [movs, partes] = await Promise.all([
    prisma.movimientoHacienda.findMany({ where: { OR: [{ campoId }, { campoDestinoId: campoId, tipo: "TRASLADO" }], fecha: { lte: fin } }, include: { campo: { select: { nombre: true } }, campoDestino: { select: { nombre: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
    prisma.parteHacienda.findMany({ where: { campoId, fecha: { lte: fin } }, orderBy: { fecha: "asc" } }),
  ]);
  // Orden dentro del día: stock inicial, movimientos de oficina, parte (nacidos/muertos/faltan) y al final el conteo
  type Ev = { fecha: Date; orden: number; f: () => PasoStock | null };
  const evs: Ev[] = [];
  let stock: Stock = {};
  let base = false;
  const paso = (fecha: Date, que: string, detalle: string, cambio: number | null, extra: Partial<PasoStock> = {}): PasoStock => ({ fecha: fIso(fecha), que, detalle, cambio, stock: { ...stock }, total: totalStock(stock), ...(base ? {} : { sinBase: true }), ...extra });
  const texto = (c: Record<string, number> | null | undefined) => Object.entries(c ?? {}).filter(([, v]) => v).map(([k, v]) => `${v} ${k === "NACIDOS" ? "nacidos" : k.toLowerCase()}`).join(" · ");
  for (const m of movs) {
    const cant = m.cantidades as Record<string, number>;
    const n = Object.values(cant).reduce((a, x) => a + (x || 0), 0);
    const entra = m.tipo === "TRASLADO" && m.campoDestinoId === campoId && m.campoId !== campoId;
    evs.push({ fecha: m.fecha, orden: m.tipo === "STOCK_INICIAL" ? 0 : 1, f: () => {
      const extra = { movimientoId: m.id, anulado: m.anulado };
      const quien = m.origen === "ENCARGADO" ? " (avisó el encargado)" : "";
      if (m.anulado) return paso(m.fecha, `${TIPOS_MOV[m.tipo as TipoMov] ?? m.tipo} (anulado)`, `${texto(cant)}${m.motivoAnulacion ? ` — ${m.motivoAnulacion}` : ""}`, 0, extra);
      if (m.tipo === "STOCK_INICIAL") { stock = {}; base = true; sumar(stock, cant, 1); return paso(m.fecha, "Stock inicial", texto(cant), null, extra); }
      if (m.tipo === "COMPRA") { sumar(stock, cant, 1); return paso(m.fecha, "Compra", texto(cant), n, extra); }
      if (m.tipo === "VENTA") { sumar(stock, cant, -1); return paso(m.fecha, "Venta", texto(cant), -n, extra); }
      if (entra) { sumar(stock, cant, 1); return paso(m.fecha, `Traslado desde ${m.campo.nombre}${quien}`, texto(cant), n, extra); }
      const aDonde = m.campoDestino?.nombre ?? (m.destinoTercero ? `un tercero (${m.destinoTercero})` : "otro campo");
      // FB-300: destino de lo que el encargado informó como movido en el parte: ya se descontó con el parte
      if (m.origen === "PARTE") return paso(m.fecha, `Destino de lo movido: ${aDonde}`, `${texto(cant)} (ya descontado en el parte)`, null, extra);
      sumar(stock, cant, -1); return paso(m.fecha, `Traslado a ${m.campoDestino?.nombre ?? (m.destinoTercero ? `un tercero (${m.destinoTercero})` : "otro campo")}${quien}`, texto(cant), -n, extra);
    } });
  }
  for (const p of partes) {
    evs.push({ fecha: p.fecha, orden: 2, f: () => {
      const det = (p.detalle ?? {}) as Detalle;
      const cambio = p.nacidos - p.muertos - p.faltantes - p.movidos; // FB-300: lo movido a otro campo sale de este
      if (!p.nacidos && !p.muertos && !p.faltantes && !p.movidos) return null;
      // FB-248: los nacidos con ternero/ternera van a esa categoría; los viejos, sin clasificar
      if (det.nacidos) sumar(stock, det.nacidos as Record<string, number>, 1); else sumar(stock, { NACIDOS: p.nacidos }, 1);
      for (const k of ["muertos", "faltantes", "movidos"] as const) {
        if (det[k]) sumar(stock, det[k] as Record<string, number>, -1);
        else if (p[k]) sumar(stock, { NACIDOS: p[k] }, -1); // parte viejo sin categoría
      }
      const partes = [p.nacidos && `${p.nacidos} nacidos`, p.muertos && `${p.muertos} muertos`, p.faltantes && `${p.faltantes} faltan`, p.movidos && `${p.movidos} movidos a otro campo`].filter(Boolean).join(" · ");
      return paso(p.fecha, "Parte del encargado", partes, cambio, { parteId: p.id });
    } });
    if (p.conteo) evs.push({ fecha: p.fecha, orden: 3, f: () => {
      const conteo = p.conteo as Record<string, number>;
      const esperado = totalStock(stock), contado = Object.values(conteo).reduce((a, x) => a + (x || 0), 0);
      // El primer conteo sin stock inicial no se puede controlar: pasa a ser la base
      const control = base ? { esperado, diferencia: contado - esperado } : {};
      stock = {}; sumar(stock, conteo, 1); base = true;
      return paso(p.fecha, "Conteo del encargado", texto(conteo), null, { contado, ...control, parteId: p.id, revisado: p.conteoRevisado });
    } });
  }
  evs.sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.orden - b.orden);
  const pasos = evs.map((e) => e.f()).filter((x): x is PasoStock => x !== null);
  return { pasos, stock, total: totalStock(stock), tieneBase: pasos.some((x) => x.que === "Stock inicial" || x.que === "Conteo del encargado") };
}

/** Stock actual calculado de un campo (por categoría), para proponerlo en el conteo del encargado. */
export const stockActual = async (campoId: number, hasta = hoyAr()) => (await evolucionStock(campoId, hasta)).stock;

/** Conteos con diferencia sin revisar (para las alertas y el aviso de la pantalla de stock). */
export async function diferenciasSinRevisar() {
  const partes = (await prisma.parteHacienda.findMany({ where: { conteoRevisado: false }, select: { campoId: true, conteo: true, campo: { select: { nombre: true } } } })).filter((p) => p.conteo !== null);
  const r: { campoId: number; campo: string; fecha: string; contado: number; esperado: number; diferencia: number; parteId: number }[] = [];
  for (const campoId of [...new Set(partes.map((p) => p.campoId))]) {
    const nombre = partes.find((p) => p.campoId === campoId)!.campo.nombre;
    for (const x of (await evolucionStock(campoId)).pasos) if (x.diferencia && !x.revisado) r.push({ campoId, campo: nombre, fecha: x.fecha, contado: x.contado!, esperado: x.esperado!, diferencia: x.diferencia, parteId: x.parteId! });
  }
  return r;
}

export async function marcarConteoRevisado(parteId: number, usuarioId: number) {
  const p = await prisma.parteHacienda.update({ where: { id: parteId }, data: { conteoRevisado: true } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "partes_hacienda", registroId: parteId, despues: { conteoRevisado: true } });
  return p.campoId;
}

const leerCantidades = (x: Record<string, string | undefined>) => {
  const c: Record<string, number> = {};
  for (const cat of CATEGORIAS_HACIENDA) {
    const t = (x[`cant__${cat}`] ?? "").trim();
    if (!t) continue;
    if (!/^\d{1,5}$/.test(t)) return null;
    if (Number(t)) c[cat] = Number(t);
  }
  return c;
};

/** Alta de un movimiento de la oficina (stock inicial, compra, venta, traslado) o del encargado (aviso de traslado). */
export async function guardarMovimiento(x: Record<string, string | undefined>, usuarioId: number, origen: "OFICINA" | "ENCARGADO" = "OFICINA", todos = false): Promise<{ ok: true; campoId: number } | { ok: false; error: string }> {
  const tipo = x.tipo as TipoMov;
  if (!(tipo in TIPOS_MOV)) return { ok: false, error: "Elegí qué es" };
  if (origen === "ENCARGADO" && tipo !== "TRASLADO") return { ok: false, error: "Solo se puede avisar un traslado" };
  // FB-300: la oficina indica a dónde fue lo que el encargado informó como movido en el parte (el origen ya se descontó)
  const deParte = origen === "OFICINA" && tipo === "TRASLADO" && x.deParte === "1";
  const campoId = Number(x.campoId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "")) return { ok: false, error: "Elegí la fecha" };
  if (x.fecha! > hoyAr()) return { ok: false, error: "La fecha no puede ser futura" };
  const cantidades = leerCantidades(x);
  if (!cantidades) return { ok: false, error: "Revisá las cantidades (números enteros)" };
  if (!Object.keys(cantidades).length) return { ok: false, error: "Poné al menos una cantidad" };
  // El encargado, solo desde su campo (FB-292: el encargado general, desde cualquiera)
  const campo = await prisma.campo.findFirst({ where: { id: campoId, activo: true, ...(origen === "ENCARGADO" && !todos ? { encargadoId: usuarioId } : {}) } });
  if (!campo) return { ok: false, error: origen === "ENCARGADO" ? "Ese campo no está a tu cargo" : "Elegí el campo" };
  let campoDestinoId: number | null = null;
  let destinoTercero: string | null = null;
  if (tipo === "TRASLADO" && x.campoDestinoId === "TERCERO") {
    // FB-299: a un tercero (fuera de la empresa)
    destinoTercero = (x.destinoTercero ?? "").trim().slice(0, 120);
    if (!destinoTercero) return { ok: false, error: "Escribí a qué tercero fueron" };
  } else if (tipo === "TRASLADO") {
    campoDestinoId = Number(x.campoDestinoId);
    if (!campoDestinoId || campoDestinoId === campoId || !(await prisma.campo.findFirst({ where: { id: campoDestinoId, activo: true } }))) return { ok: false, error: "Elegí a qué campo van (otro campo)" };
  }
  if (deParte) {
    const pend = (await movidosSinDestino(campoId)).find((p) => p.fecha === x.fecha);
    if (!pend) return { ok: false, error: "Ese día no hay animales movidos pendientes de indicar a dónde fueron" };
    for (const [c, v] of Object.entries(cantidades)) if (v > (pend.pendientes[c] ?? 0)) return { ok: false, error: `De ${c.toLowerCase()} quedan ${pend.pendientes[c] ?? 0} por indicar` };
  }
  const m = await prisma.movimientoHacienda.create({ data: { campoId, fecha: diaUtc(x.fecha!), tipo, cantidades, campoDestinoId, destinoTercero, origen: deParte ? "PARTE" : origen, observaciones: x.observaciones?.trim().slice(0, 500) || null, usuarioId } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "partes_hacienda", registroId: `mov-${m.id}`, despues: m });
  return { ok: true, campoId };
}

export async function anularMovimiento(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo" };
  const m = await prisma.movimientoHacienda.findUnique({ where: { id } });
  if (!m || m.anulado) return { ok: false as const, error: "Movimiento inexistente o ya anulado" };
  const g = await prisma.movimientoHacienda.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "partes_hacienda", registroId: `mov-${id}`, antes: m, despues: g });
  return { ok: true as const, campoId: m.campoId };
}

/**
 * FB-300: animales que el encargado informó como movidos en el parte y todavía no se indicó a dónde fueron (por campo,
 * día y categoría). Se completan cargando traslados «de lo movido» (origen PARTE).
 */
export async function movidosSinDestino(campoId?: number) {
  const partes = await prisma.parteHacienda.findMany({ where: { movidos: { gt: 0 }, ...(campoId ? { campoId } : {}) }, orderBy: [{ fecha: "asc" }], select: { campoId: true, fecha: true, detalle: true, campo: { select: { nombre: true } } } });
  if (!partes.length) return [];
  const asignados = await prisma.movimientoHacienda.findMany({ where: { origen: "PARTE", anulado: false, campoId: { in: [...new Set(partes.map((p) => p.campoId))] } }, select: { campoId: true, fecha: true, cantidades: true } });
  const r: { campoId: number; campo: string; fecha: string; pendientes: Record<string, number>; total: number }[] = [];
  for (const p of partes) {
    const pend: Record<string, number> = { ...((p.detalle as Detalle | null)?.movidos ?? {}) } as Record<string, number>;
    for (const a of asignados) if (a.campoId === p.campoId && a.fecha.getTime() === p.fecha.getTime()) for (const [c, v] of Object.entries(a.cantidades as Record<string, number>)) pend[c] = (pend[c] ?? 0) - (v || 0);
    for (const c of Object.keys(pend)) if (pend[c] <= 0) delete pend[c];
    const total = Object.values(pend).reduce((a, x) => a + x, 0);
    if (total > 0) r.push({ campoId: p.campoId, campo: p.campo.nombre, fecha: fIso(p.fecha), pendientes: pend, total });
  }
  return r;
}

/** FB-247: el aviso de traslado del encargado está armado pero oculto hasta habilitarlo (parámetro en 1). */
export async function trasladoHabilitado() {
  const p = await prisma.parametro.findUnique({ where: { clave: "HACIENDA_TRASLADO_ENCARGADO" } });
  return p?.activo === true && p.valor.trim() === "1";
}
