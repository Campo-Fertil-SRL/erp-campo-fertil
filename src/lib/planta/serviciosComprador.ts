// FB-424: servicios que cobra el comprador (la planta de destino) por cada CTG que descarga: una lista de precios por
// comprador (y cereal) con su forma de cálculo, y los servicios de cada egreso calculados con los datos de la descarga
// (t de descarga, t con merma y humedad) y la humedad base del cereal. Se cobran por la CTG entera.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { CALCULOS_SERVICIO, CONCEPTOS_GASTO_COMPRADOR, calcularServicios, type PrecioComprador, type ServicioCalculado } from "./serviciosCalculo";
export { CALCULOS_SERVICIO, calcularServicios, nombreCalculo, type PrecioComprador, type ServicioCalculado } from "./serviciosCalculo";

/** Precios activos de un comprador (o de todos), como los usa el cálculo. */
export async function preciosComprador(compradorId?: number, db: Tx | typeof prisma = prisma): Promise<PrecioComprador[]> {
  const ps = await db.precioServicioComprador.findMany({ where: { activo: true, ...(compradorId ? { compradorId } : {}) }, orderBy: [{ compradorId: "asc" }, { id: "asc" }] });
  return ps.map((p) => ({ id: p.id, compradorId: p.compradorId, productoId: p.productoId, concepto: p.concepto, calculo: p.calculo, precio: Number(p.precio), moneda: p.moneda, humedadDesde: p.humedadDesde === null ? null : Number(p.humedadDesde), porFraccion: p.porFraccion }));
}

/** Servicios propuestos para un egreso con los precios actuales de su comprador. */
export async function serviciosPropuestos(egresoId: number, db: Tx | typeof prisma = prisma) {
  const e = await db.egresoPlanta.findUnique({ where: { id: egresoId }, select: { compradorId: true, productoId: true, kgNetos: true, kgDescargados: true, kgAplicados: true, humedadDescarga: true, producto: { select: { humedadBase: true } } } });
  if (!e?.compradorId) return [];
  const precios = await preciosComprador(e.compradorId, db);
  return calcularServicios(precios, { productoId: e.productoId, kgNetos: e.kgNetos, kgDescargados: e.kgDescargados, kgAplicados: e.kgAplicados, humedadDescarga: e.humedadDescarga === null ? null : Number(e.humedadDescarga) }, e.producto.humedadBase === null ? null : Number(e.producto.humedadBase));
}

const r2 = (x: number) => Math.round(x * 100) / 100;
export type ServicioEntrada = { concepto: string; calculo: string; precio: string; moneda: string; cantidad: string; puntos?: string; factura?: string };
const num = (v?: string) => { const p = parsearNumero((v ?? "").trim()); return p === null || p === "NaN" ? null : Number(p); };

/** Valida los servicios que vienen del formulario del egreso: precio × cantidad (× puntos) = importe. */
export function leerServicios(items: ServicioEntrada[]): { ok: true; servicios: Omit<ServicioCalculado, "detalle">[] & { factura?: string | null }[] } | { ok: false; error: string } {
  const out: (Omit<ServicioCalculado, "detalle"> & { factura: string | null })[] = [];
  for (const it of items) {
    if (!CONCEPTOS_GASTO_COMPRADOR.some(([k]) => k === it.concepto)) return { ok: false, error: "Servicio inválido" };
    const precio = num(it.precio), cantidad = num(it.cantidad), puntos = it.calculo === "PUNTO_EXCEDENTE" ? num(it.puntos) : null;
    if (precio === null && cantidad === null) continue;
    if (precio === null || precio < 0 || cantidad === null || cantidad < 0 || (it.calculo === "PUNTO_EXCEDENTE" && (puntos === null || puntos < 0))) return { ok: false, error: "Revisá el precio y la cantidad de los servicios del comprador" };
    const importe = r2(precio * cantidad * (puntos ?? 1));
    if (importe <= 0) continue;
    out.push({ concepto: it.concepto, calculo: CALCULOS_SERVICIO.some(([c]) => c === it.calculo) ? it.calculo : "UNIDAD", precio, moneda: it.moneda === "ARS" ? "ARS" : "USD", cantidad, puntos, importe, factura: (it.factura ?? "").trim().slice(0, 40) || null });
  }
  return { ok: true, servicios: out };
}

/** Guarda los servicios de un egreso (reemplaza los que tenía). */
export async function guardarServiciosEgreso(tx: Tx, egresoId: number, servicios: (Omit<ServicioCalculado, "detalle"> & { factura?: string | null })[]) {
  // FB-430: el dólar y la fecha de la factura se conservan si el servicio sigue con la misma factura
  const antes = new Map((await tx.servicioEgreso.findMany({ where: { egresoId } })).map((s) => [s.concepto, s]));
  await tx.servicioEgreso.deleteMany({ where: { egresoId } });
  if (servicios.length) await tx.servicioEgreso.createMany({ data: servicios.map((s) => {
    const a = antes.get(s.concepto), misma = !!a?.factura && a.factura === (s.factura ?? null);
    return { egresoId, concepto: s.concepto, calculo: s.calculo, precio: String(s.precio), moneda: s.moneda, cantidad: String(s.cantidad), puntos: s.puntos === null ? null : String(s.puntos), importe: String(s.importe), factura: s.factura ?? null, cotizacion: misma ? a!.cotizacion : null, fechaFactura: misma ? a!.fechaFactura : null };
  }) });
}

/** FB-430: servicios de los compradores (de los egresos no anulados), con filtros. */
export async function listarServiciosComprador(f: { compradorId?: number | null; desde?: string; hasta?: string; estado?: string; concepto?: string; q?: string; factura?: string }) {
  const fecha = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : undefined);
  const desde = fecha(f.desde), hasta = fecha(f.hasta);
  const q = f.q?.trim();
  return prisma.servicioEgreso.findMany({
    where: {
      egreso: { anulado: false, ...(f.compradorId ? { compradorId: f.compradorId } : {}), ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}), ...(q ? { OR: [{ ctg: { contains: q.replace(/\D/g, "") || q } }, { cartaPorte: { contains: q } }] } : {}) },
      // FB-444: con N° de factura, los de esa factura (cualquiera sea «Mostrar»)
      ...(f.factura?.trim() ? { factura: { contains: f.factura.trim(), mode: "insensitive" as const } } : f.estado === "con" ? { factura: { not: null } } : f.estado === "todos" ? {} : { factura: null }),
      ...(f.concepto ? { concepto: f.concepto } : {}),
    },
    include: { egreso: { select: { id: true, numero: true, fecha: true, ctg: true, cartaPorte: true, comprador: { select: { razonSocial: true } }, producto: { select: { nombre: true } } } } },
    orderBy: [{ egreso: { fecha: "asc" } }, { egresoId: "asc" }, { id: "asc" }],
    take: 3000,
  });
}

/** FB-444: totales por factura (y lo que no tiene factura): cantidad, US$, $ y en pesos con el dólar de cada factura. */
export async function totalesPorFactura(compradorId?: number | null) {
  const g = await prisma.servicioEgreso.groupBy({ by: ["factura", "moneda", "cotizacion"], where: { egreso: { anulado: false, ...(compradorId ? { compradorId } : {}) } }, _sum: { importe: true }, _count: true, _max: { fechaFactura: true } });
  const por = new Map<string, { factura: string | null; servicios: number; usd: number; ars: number; pesos: number; faltaDolar: boolean; fecha: Date | null }>();
  for (const x of g) {
    const k = x.factura ?? "", t = por.get(k) ?? { factura: x.factura, servicios: 0, usd: 0, ars: 0, pesos: 0, faltaDolar: false, fecha: null };
    const imp = Number(x._sum.importe ?? 0);
    t.servicios += x._count;
    if (x.moneda === "USD") { t.usd += imp; if (x.cotizacion) t.pesos += imp * Number(x.cotizacion); else t.faltaDolar = true; } else { t.ars += imp; t.pesos += imp; }
    if (x._max.fechaFactura && (!t.fecha || x._max.fechaFactura > t.fecha)) t.fecha = x._max.fechaFactura;
    por.set(k, t);
  }
  // Primero lo que no tiene factura; después las facturas, la más nueva primero
  return [...por.values()].sort((a, b) => (a.factura === null ? -1 : b.factura === null ? 1 : (b.fecha?.getTime() ?? 0) - (a.fecha?.getTime() ?? 0) || (b.factura ?? "").localeCompare(a.factura ?? "")));
}

/** FB-430: a los servicios tildados, el N° de factura, su fecha y el dólar (vacío el N°: se quita la factura). */
export async function asignarFacturaServicios(ids: number[], x: { factura?: string; cotizacion?: string; fecha?: string }, usuarioId: number): Promise<{ ok: true; cantidad: number } | { ok: false; error: string }> {
  if (!ids.length) return { ok: false, error: "Tildá los servicios" };
  const ss = await prisma.servicioEgreso.findMany({ where: { id: { in: ids }, egreso: { anulado: false } } });
  if (ss.length !== ids.length) return { ok: false, error: "Algún servicio no existe o es de un egreso anulado" };
  const factura = (x.factura ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40) || null;
  const cot = x.cotizacion?.trim() ? num(x.cotizacion) : null;
  if (x.cotizacion?.trim() && (cot === null || cot <= 0)) return { ok: false, error: "Dólar inválido" };
  if (factura && cot === null && ss.some((s) => s.moneda === "USD")) return { ok: false, error: "Hay servicios en US$: cargá el dólar de la factura para pasarlos a pesos" };
  const fecha = x.fecha && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) ? new Date(`${x.fecha}T00:00:00Z`) : null;
  await prisma.$transaction(async (tx) => {
    await tx.servicioEgreso.updateMany({ where: { id: { in: ids } }, data: factura ? { factura, cotizacion: cot === null ? null : String(cot), fechaFactura: fecha } : { factura: null, cotizacion: null, fechaFactura: null } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: "servicios-comprador", antes: { servicios: ss.map((s) => ({ id: s.id, factura: s.factura, cotizacion: s.cotizacion?.toString() ?? null })) } as never, despues: { ids, factura, cotizacion: cot, fecha: x.fecha ?? null } }, tx);
  });
  return { ok: true, cantidad: ids.length };
}

/** Alta / edición / baja de un precio de la lista de un comprador. */
export async function guardarPrecioComprador(x: { id?: number; compradorId: string; productoId?: string; concepto: string; calculo: string; precio: string; moneda: string; humedadDesde?: string; porFraccion?: boolean; activo?: boolean }, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const compradorId = Number(x.compradorId);
  if (!Number.isInteger(compradorId) || !(await prisma.cliente.findUnique({ where: { id: compradorId } }))) return { ok: false, error: "Elegí el comprador" };
  if (!CONCEPTOS_GASTO_COMPRADOR.some(([k]) => k === x.concepto)) return { ok: false, error: "Elegí el servicio" };
  if (!CALCULOS_SERVICIO.some(([k]) => k === x.calculo)) return { ok: false, error: "Elegí cómo se calcula" };
  const precio = num(x.precio);
  if (precio === null || precio < 0) return { ok: false, error: "Precio inválido" };
  const hum = x.humedadDesde?.trim() ? num(x.humedadDesde) : null;
  if (x.humedadDesde?.trim() && (hum === null || hum < 0 || hum > 60)) return { ok: false, error: "Humedad inválida" };
  const productoId = x.productoId && /^\d+$/.test(x.productoId) ? Number(x.productoId) : null;
  const data = { compradorId, productoId, concepto: x.concepto, calculo: x.calculo, precio: new Decimal(precio).toString(), moneda: x.moneda === "ARS" ? "ARS" : "USD", humedadDesde: hum === null ? null : String(hum), porFraccion: x.porFraccion ?? true, activo: x.activo ?? true, usuarioId };
  const antes = x.id ? await prisma.precioServicioComprador.findUnique({ where: { id: x.id } }) : null;
  if (x.id && !antes) return { ok: false, error: "No existe" };
  if (!x.id && (await prisma.precioServicioComprador.findFirst({ where: { compradorId, productoId, concepto: x.concepto, activo: true } }))) return { ok: false, error: "Ese servicio ya tiene precio para este comprador y cereal: cambialo en su fila" };
  const g = antes ? await prisma.precioServicioComprador.update({ where: { id: antes.id }, data }) : await prisma.precioServicioComprador.create({ data });
  await auditar({ usuarioId, operacion: antes ? "EDITAR" : "CREAR", modulo: "planta", registroId: `precio-comprador-${g.id}`, antes: antes ?? undefined, despues: g });
  return { ok: true };
}

/** Calcula y guarda los servicios de los egresos de un comprador que todavía no tienen ninguno (no toca los cargados). */
export async function completarServiciosComprador(compradorId: number | null, usuarioId: number) {
  const egs = await prisma.egresoPlanta.findMany({ where: { ...(compradorId ? { compradorId } : { compradorId: { not: null } }), anulado: false, servicios: { none: {} } }, select: { id: true } });
  let hechos = 0;
  for (const e of egs) {
    const s = await serviciosPropuestos(e.id);
    if (!s.length) continue;
    await prisma.$transaction(async (tx) => {
      await guardarServiciosEgreso(tx, e.id, s);
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: e.id, despues: { serviciosComprador: s } }, tx);
    });
    hechos++;
  }
  return { hechos, revisados: egs.length };
}

/**
 * FB-441: a los egresos que ya tienen servicios, les agrega el servicio elegido de la lista de precios de su comprador
 * (por ejemplo, uno nuevo de la lista) si no lo tienen. Los que ya están (con su importe, cambios a mano y factura) no se tocan.
 */
export async function agregarServiciosFaltantes(compradorId: number | null, usuarioId: number, concepto?: string | null) {
  const egs = await prisma.egresoPlanta.findMany({ where: { ...(compradorId ? { compradorId } : { compradorId: { not: null } }), anulado: false, servicios: { some: {} } }, select: { id: true, servicios: { select: { concepto: true } } } });
  let egresos = 0, servicios = 0;
  for (const e of egs) {
    const tiene = new Set(e.servicios.map((x) => x.concepto));
    // Solo el servicio elegido (por ejemplo, el que se agregó a la lista); sin elegir, todos los que falten
    const faltan = (await serviciosPropuestos(e.id)).filter((x) => !tiene.has(x.concepto) && (!concepto || x.concepto === concepto));
    if (!faltan.length) continue;
    await prisma.$transaction(async (tx) => {
      await tx.servicioEgreso.createMany({ data: faltan.map((x) => ({ egresoId: e.id, concepto: x.concepto, calculo: x.calculo, precio: String(x.precio), moneda: x.moneda, cantidad: String(x.cantidad), puntos: x.puntos === null ? null : String(x.puntos), importe: String(x.importe) })) });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: e.id, despues: { serviciosAgregados: faltan } }, tx);
    });
    egresos++; servicios += faltan.length;
  }
  return { egresos, servicios, revisados: egs.length };
}

/** FB-434: egresos sin servicios del comprador cargados, con el motivo (y si se pueden calcular con su lista). */
export async function egresosSinServicios(compradorId?: number | null) {
  const egs = await prisma.egresoPlanta.findMany({
    where: { anulado: false, servicios: { none: {} }, ...(compradorId ? { compradorId } : {}) },
    select: { id: true, numero: true, fecha: true, ctg: true, cartaPorte: true, compradorId: true, productoId: true, kgNetos: true, kgDescargados: true, kgAplicados: true, humedadDescarga: true,
      comprador: { select: { razonSocial: true } }, titular: { select: { razonSocial: true } }, producto: { select: { nombre: true, humedadBase: true } } },
    orderBy: [{ fecha: "asc" }, { numero: "asc" }], take: 2000,
  });
  const precios = await preciosComprador();
  return egs.map((e) => {
    const lista = precios.filter((p) => p.compradorId === e.compradorId);
    const calc = e.compradorId && lista.length ? calcularServicios(lista, { productoId: e.productoId, kgNetos: e.kgNetos, kgDescargados: e.kgDescargados, kgAplicados: e.kgAplicados, humedadDescarga: e.humedadDescarga === null ? null : Number(e.humedadDescarga) }, e.producto.humedadBase === null ? null : Number(e.producto.humedadBase)) : [];
    const motivo = !e.compradorId ? "No tiene comprador («Se le entrega a»)" : !lista.length ? `${e.comprador?.razonSocial ?? "El comprador"} no tiene lista de precios` : !calc.length ? "Con su lista no da ningún servicio (faltan los kg de descarga o la humedad)" : e.kgDescargados === null ? "Se puede calcular (todavía sin kg de descarga: con los netos)" : "Se puede calcular";
    return { ...e, motivo, calculable: calc.length > 0 };
  });
}
