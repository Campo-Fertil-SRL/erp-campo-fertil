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
  await tx.servicioEgreso.deleteMany({ where: { egresoId } });
  if (servicios.length) await tx.servicioEgreso.createMany({ data: servicios.map((s) => ({ egresoId, concepto: s.concepto, calculo: s.calculo, precio: String(s.precio), moneda: s.moneda, cantidad: String(s.cantidad), puntos: s.puntos === null ? null : String(s.puntos), importe: String(s.importe), factura: s.factura ?? null })) });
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
export async function completarServiciosComprador(compradorId: number, usuarioId: number) {
  const egs = await prisma.egresoPlanta.findMany({ where: { compradorId, anulado: false, servicios: { none: {} } }, select: { id: true } });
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
