// Órdenes de compra: alta/edición (solo en borrador), circuito de estados y recepción parcial.
// El stock solo sube al confirmar una recepción, al precio congelado en la orden.
import { siguienteNumero } from "../talonarios";
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { ingresarStockTx } from "../agro/stock";
import { altaCubiertasTx } from "../flota/cubiertas";
import { parsearNumero } from "../validaciones";
import { existeCentroCosto } from "../costos/centros";
import { cargarTabla } from "../cotizaciones";
import {
  ESTADOS_PENDIENTES, ESTADOS_RECIBIBLES, TRANSICIONES_OC, estadoPorRecepcion, infoEstadoOC, numeroOrden, numeroRecepcion,
  permisoTransicion, sugerenciaReposicion, totalesOrden, type EstadoOC,
} from "./calculos";

type Errores = Record<string, string>;
export type Resultado<T = { id: number }> = ({ ok: true } & T) | { ok: false; errores: Errores };

/** moneda (FB-495): del precio del renglón (ARS | USD): se elige siempre */
export interface LineaEntrada { articuloId: string; cantidad: string; precioUnitario: string; alicuotaIva: string; detalle?: string; moneda?: string }
export interface EntradaOrden {
  fecha: string;
  proveedorId: string;
  depositoId: string;
  centroCosto: string;
  equipoId: string;
  campoId: string;
  fechaEntrega: string;
  condicionPago: string;
  observaciones: string;
  lineas: LineaEntrada[];
}

const fechaDe = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const num = (s: string) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? p : null; };

/** Valida la orden y devuelve los datos listos para guardar (con los totales calculados en el servidor). */
async function validarOrden(e: EntradaOrden) {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const fechaEntrega = e.fechaEntrega ? fechaDe(e.fechaEntrega) : null;
  if (e.fechaEntrega && !fechaEntrega) errores.fechaEntrega = "Fecha inválida";
  if (fecha && fechaEntrega && fechaEntrega < fecha) errores.fechaEntrega = "No puede ser anterior a la fecha de la orden";
  const proveedorId = e.proveedorId ? Number(e.proveedorId) : null;
  if (proveedorId && !(await prisma.proveedor.findFirst({ where: { id: proveedorId, activo: true } }))) errores.proveedorId = "Proveedor inválido";
  const depositoId = Number(e.depositoId) || 0;
  if (!depositoId || !(await prisma.deposito.findFirst({ where: { id: depositoId, activo: true } }))) errores.depositoId = "Elegí el depósito de destino";
  const centroCosto = e.centroCosto || null;
  if (centroCosto && !(await existeCentroCosto(centroCosto))) errores.centroCosto = "Centro de costo inválido";
  const equipoId = e.equipoId ? Number(e.equipoId) : null;
  if (equipoId && !(await prisma.equipo.findUnique({ where: { id: equipoId } }))) errores.equipoId = "Equipo inválido";
  const campoId = e.campoId ? Number(e.campoId) : null;
  if (campoId && !(await prisma.campo.findUnique({ where: { id: campoId } }))) errores.campoId = "Campo inválido";

  const lineas = e.lineas.filter((l) => l.articuloId || l.cantidad || l.precioUnitario);
  if (!lineas.length) errores.lineas = "Agregá al menos un artículo";
  const articulos = await prisma.articulo.findMany({ where: { id: { in: lineas.map((l) => Number(l.articuloId) || 0) } } });
  const items = lineas.map((l, i) => {
    const art = articulos.find((a) => a.id === Number(l.articuloId));
    const cantidad = num(l.cantidad), precio = num(l.precioUnitario), alic = num(l.alicuotaIva || "21");
    if (!art) errores[`linea${i}`] = "Elegí el artículo";
    else if (!art.activo) errores[`linea${i}`] = `${art.nombre} está inactivo`;
    else if (!cantidad || new Decimal(cantidad).lte(0)) errores[`linea${i}`] = `${art.nombre}: cantidad inválida`;
    else if (art.tipo === "CUBIERTA" && !new Decimal(cantidad).isInteger()) errores[`linea${i}`] = `${art.nombre}: las cubiertas se piden por unidad entera`;
    else if (precio === null || new Decimal(precio).isNegative()) errores[`linea${i}`] = `${art.nombre}: precio inválido`;
    else if (alic === null || new Decimal(alic).isNegative() || new Decimal(alic).gt(100)) errores[`linea${i}`] = `${art.nombre}: IVA inválido`;
    else if (l.moneda !== "ARS" && l.moneda !== "USD") errores[`linea${i}`] = `${art.nombre}: elegí si el precio es en pesos o en dólares`; // FB-495
    return { articuloId: Number(l.articuloId), cantidad: cantidad ?? "0", precioUnitario: precio ?? "0", alicuotaIva: alic ?? "21", detalle: l.detalle?.trim() || null, moneda: l.moneda === "USD" ? "USD" : "ARS" };
  });
  // FB-495: los totales de la orden van por moneda (los renglones en dólares, aparte)
  const t = totalesOrden(items);
  const deMoneda = (m: string) => totalesOrden(items.filter((x) => x.moneda === m));
  const ars = deMoneda("ARS"), usd = deMoneda("USD");
  return {
    errores,
    datos: {
      fecha: fecha!, proveedorId, depositoId, centroCosto, equipoId, campoId, fechaEntrega,
      condicionPago: e.condicionPago.trim() || null, observaciones: e.observaciones.trim() || null,
      subtotal: ars.subtotal.toString(), iva: ars.iva.toString(), total: ars.total.toString(),
      subtotalUsd: usd.subtotal.toString(), ivaUsd: usd.iva.toString(), totalUsd: usd.total.toString(),
    },
    items: items.map((it, i) => ({ ...it, subtotal: t.porLinea[i].subtotal.toString() })),
  };
}

export async function crearOrden(e: EntradaOrden, usuarioId: number, esDemo = false): Promise<Resultado> {
  const v = await validarOrden(e);
  if (Object.keys(v.errores).length) return { ok: false, errores: v.errores };
  const oc = await prisma.$transaction(async (tx) => {
    const oc = await tx.ordenCompra.create({ data: { numero: await siguienteNumero(tx, "ORDEN_COMPRA"), ...v.datos, creadoPorId: usuarioId, esDemo, items: { create: v.items } } });
    await tx.historialOrdenCompra.create({ data: { ordenId: oc.id, desde: null, hacia: "BORRADOR", usuarioId, observacion: "Orden creada" } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "compras", registroId: oc.id, despues: { numero: numeroOrden(oc.numero), total: v.datos.total } }, tx);
    return oc;
  });
  return { ok: true, id: oc.id };
}

/** Solo se edita en borrador: una orden ya enviada a aprobación se devuelve a borrador para cambiarla. */
export async function actualizarOrden(id: number, e: EntradaOrden, usuarioId: number): Promise<Resultado> {
  const actual = await prisma.ordenCompra.findUnique({ where: { id }, include: { items: true } });
  if (!actual) return { ok: false, errores: { general: "La orden no existe" } };
  if (actual.estado !== "BORRADOR") return { ok: false, errores: { general: `La orden está ${infoEstadoOC(actual.estado).nombre.toLowerCase()}: solo se edita en borrador` } };
  const v = await validarOrden(e);
  if (Object.keys(v.errores).length) return { ok: false, errores: v.errores };
  await prisma.$transaction(async (tx) => {
    await tx.itemOrdenCompra.deleteMany({ where: { ordenId: id } });
    await tx.ordenCompra.update({ where: { id }, data: { ...v.datos, items: { create: v.items } } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "compras", registroId: id, antes: { total: actual.total.toString(), items: actual.items.length }, despues: { total: v.datos.total, items: v.items.length } }, tx);
  });
  return { ok: true, id };
}

/** Cambio de estado manual. `permisos` son los del usuario (la autorización real es por permiso, nunca por rol). */
export async function cambiarEstadoOrden(id: number, hacia: EstadoOC, usuarioId: number, permisos: string[], observacion?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ordenes_compra WHERE id = ${id} FOR UPDATE`;
    const oc = await tx.ordenCompra.findUnique({ where: { id }, include: { items: true } });
    if (!oc) return { ok: false as const, error: "La orden no existe" };
    const desde = oc.estado as EstadoOC;
    if (!TRANSICIONES_OC[desde]?.includes(hacia)) return { ok: false as const, error: `No se puede pasar de ${infoEstadoOC(desde).nombre} a ${infoEstadoOC(hacia).nombre}` };
    const permiso = permisoTransicion(desde, hacia);
    if (!permisos.includes(permiso)) return { ok: false as const, error: "No tenés permiso para esta acción" };
    if (hacia === "EMITIDA" && !oc.proveedorId) return { ok: false as const, error: "Para emitir la orden indicá el proveedor (devolvela a borrador o editala antes de aprobar)" };
    if ((hacia === "SOLICITADA" || hacia === "APROBADA") && !oc.items.length) return { ok: false as const, error: "La orden no tiene artículos" };
    if (hacia === "CANCELADA" && oc.items.some((i) => new Decimal(i.cantidadRecibida.toString()).gt(0))) return { ok: false as const, error: "Ya tiene mercadería recibida: cerrala con lo recibido" };
    if ((hacia === "CANCELADA" || desde === "SOLICITADA" && hacia === "BORRADOR") && !observacion?.trim()) return { ok: false as const, error: "Indicá el motivo" };
    const data: Record<string, unknown> = { estado: hacia };
    if (hacia === "APROBADA") { data.aprobadoPorId = usuarioId; data.aprobadoEn = new Date(); }
    if (hacia === "BORRADOR") { data.aprobadoPorId = null; data.aprobadoEn = null; }
    await tx.ordenCompra.update({ where: { id }, data });
    const obs = hacia === "RECIBIDA" ? `Cerrada con lo recibido (saldo pendiente cancelado)${observacion?.trim() ? `: ${observacion.trim()}` : ""}` : observacion?.trim() || null;
    await tx.historialOrdenCompra.create({ data: { ordenId: id, desde, hacia, observacion: obs, usuarioId } });
    await auditar({ usuarioId, operacion: "CAMBIO_ESTADO", modulo: "compras", registroId: id, antes: { estado: desde }, despues: { estado: hacia, observacion: obs } }, tx);
    return { ok: true as const };
  });
}

export interface EntradaRecepcion { fecha: string; depositoId: string; remito: string; observaciones: string; lineas: { itemId: string; cantidad: string; loteProveedor?: string; vencimiento?: string }[] }

/**
 * Recepción (total o parcial): por cada línea sube el stock al precio de la orden, o —si el artículo es una
 * cubierta— crea cada cubierta con su código propio (sin duplicar el stock). No se puede recibir más de lo pendiente.
 */
export async function recibirOrden(id: number, r: EntradaRecepcion, usuarioId: number, esDemo = false): Promise<Resultado<{ id: number; codigosCubiertas: string[] }>> {
  const errores: Errores = {};
  const fecha = fechaDe(r.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const depositoId = Number(r.depositoId) || 0;
  if (!depositoId || !(await prisma.deposito.findFirst({ where: { id: depositoId, activo: true } }))) errores.depositoId = "Elegí el depósito";
  const lineas = r.lineas.map((l) => ({ ...l, cant: num(l.cantidad) })).filter((l) => l.cantidad.trim() !== "");
  for (const l of lineas) {
    if (!l.cant || new Decimal(l.cant).isNegative()) errores[`item${l.itemId}`] = "Cantidad inválida";
    else if (l.vencimiento && !fechaDe(l.vencimiento)) errores[`item${l.itemId}`] = "Vencimiento inválido";
  }
  const aRecibir = lineas.filter((l) => l.cant && new Decimal(l.cant).gt(0));
  if (!aRecibir.length && !Object.keys(errores).length) errores.general = "Indicá la cantidad recibida de al menos un artículo";
  if (Object.keys(errores).length) return { ok: false, errores };

  try {
    return await prisma.$transaction(async (tx) => {
      // Bloquea la orden: dos recepciones simultáneas no pueden pasarse de lo pedido.
      await tx.$queryRaw`SELECT id FROM ordenes_compra WHERE id = ${id} FOR UPDATE`;
      const oc = await tx.ordenCompra.findUnique({ where: { id }, include: { items: { include: { articulo: true } } } });
      if (!oc) throw new ErrorRecepcion({ general: "La orden no existe" });
      if (!ESTADOS_RECIBIBLES.includes(oc.estado as EstadoOC)) throw new ErrorRecepcion({ general: `La orden está ${infoEstadoOC(oc.estado).nombre.toLowerCase()}: se recibe una vez emitida` });
      const e: Errores = {};
      for (const l of aRecibir) {
        const item = oc.items.find((i) => i.id === Number(l.itemId));
        if (!item) { e[`item${l.itemId}`] = "El artículo no pertenece a esta orden"; continue; }
        const pendiente = new Decimal(item.cantidad.toString()).sub(new Decimal(item.cantidadRecibida.toString()));
        if (new Decimal(l.cant!).gt(pendiente)) e[`item${l.itemId}`] = `${item.articulo.nombre}: quedan ${pendiente.toString()} pendientes`;
        else if (item.articulo.tipo === "CUBIERTA" && !new Decimal(l.cant!).isInteger()) e[`item${l.itemId}`] = `${item.articulo.nombre}: las cubiertas se reciben por unidad entera`;
      }
      if (Object.keys(e).length) throw new ErrorRecepcion(e);
      // FB-495: renglones en dólares: el costo del stock va en pesos, con el dólar divisa venta del día de la recepción (o el último anterior)
      const hayUsd = aRecibir.some((l) => oc.items.find((i) => i.id === Number(l.itemId))?.moneda === "USD");
      const cotizacion = hayUsd ? (await cargarTabla(["DOLAR_DIVISA"])).al("DOLAR_DIVISA", fecha!)?.valor ?? null : null;
      if (hayUsd && !cotizacion) throw new ErrorRecepcion({ general: "Hay artículos en dólares y no hay dólar divisa cargado a la fecha de la recepción: cargalo en Cotizaciones" });

      const rec = await tx.recepcion.create({ data: { numero: await siguienteNumero(tx, "RECEPCION"), ordenId: id, fecha: fecha!, depositoId, remito: r.remito.trim() || null, observaciones: r.observaciones.trim() || null, cotizacion: cotizacion?.toString() ?? null, usuarioId, esDemo } });
      const codigosCubiertas: string[] = [];
      for (const l of aRecibir) {
        const item = oc.items.find((i) => i.id === Number(l.itemId))!;
        const costo = item.moneda === "USD" && cotizacion ? new Decimal(item.precioUnitario.toString()).mul(cotizacion).toDecimalPlaces(4).toString() : item.precioUnitario.toString();
        await tx.recepcionItem.create({ data: { recepcionId: rec.id, itemOrdenId: item.id, cantidad: l.cant!, costoUnitario: costo } });
        await tx.itemOrdenCompra.update({ where: { id: item.id }, data: { cantidadRecibida: { increment: l.cant! } } });
        if (item.articulo.tipo === "CUBIERTA") {
          codigosCubiertas.push(...(await altaCubiertasTx(tx, {
            cantidad: Number(l.cant), medida: item.articulo.medida || item.articulo.nombre, marca: item.articulo.nombre, proveedorId: oc.proveedorId, fechaCompra: fecha!,
            costoUnitario: costo, articuloId: item.articuloId, recepcionId: rec.id, detalle: `Compra ${numeroOrden(oc.numero)} · ${numeroRecepcion(rec.numero)}`, esDemo,
          }, usuarioId)));
        } else {
          await ingresarStockTx(tx, {
            articuloId: item.articuloId, depositoId, cantidad: l.cant!, costoUnitario: costo, fecha: fecha!, proveedorId: oc.proveedorId,
            comprobante: `${numeroOrden(oc.numero)}${r.remito.trim() ? ` · remito ${r.remito.trim()}` : ""}`, loteProveedor: l.loteProveedor?.trim() || null,
            vencimiento: l.vencimiento ? fechaDe(l.vencimiento) : null, recepcionId: rec.id, esDemo,
          }, usuarioId);
        }
      }
      const items = await tx.itemOrdenCompra.findMany({ where: { ordenId: id } });
      const nuevo = estadoPorRecepcion(items.map((i) => ({ cantidad: i.cantidad.toString(), cantidadRecibida: i.cantidadRecibida.toString() })));
      if (nuevo !== oc.estado) {
        await tx.ordenCompra.update({ where: { id }, data: { estado: nuevo } });
        await tx.historialOrdenCompra.create({ data: { ordenId: id, desde: oc.estado, hacia: nuevo, observacion: `Recepción ${numeroRecepcion(rec.numero)}`, usuarioId } });
      }
      await auditar({ usuarioId, operacion: "RECEPCION", modulo: "compras", registroId: id, despues: { recepcion: numeroRecepcion(rec.numero), lineas: aRecibir.map((l) => ({ item: l.itemId, cantidad: l.cant })), cubiertas: codigosCubiertas } }, tx);
      return { ok: true as const, id: rec.id, codigosCubiertas };
    });
  } catch (err) {
    if (err instanceof ErrorRecepcion) return { ok: false, errores: err.errores };
    throw err;
  }
}

class ErrorRecepcion extends Error {
  constructor(public errores: Errores) { super("Recepción inválida"); }
}

/** Cantidades pedidas y todavía no recibidas, por artículo (órdenes solicitadas, aprobadas, emitidas o parciales). */
export async function pedidoPendientePorArticulo(tx: Tx | typeof prisma = prisma): Promise<Map<number, Decimal>> {
  const items = await tx.itemOrdenCompra.findMany({ where: { orden: { estado: { in: ESTADOS_PENDIENTES } } }, select: { articuloId: true, cantidad: true, cantidadRecibida: true } });
  const m = new Map<number, Decimal>();
  for (const i of items) m.set(i.articuloId, (m.get(i.articuloId) ?? new Decimal(0)).add(new Decimal(i.cantidad.toString()).sub(new Decimal(i.cantidadRecibida.toString()))));
  return m;
}

/** Stock actual por artículo: saldos en depósitos o, para cubiertas, las unidades en stock de ese artículo/medida. */
export async function stockPorArticulo(): Promise<Map<number, Decimal>> {
  const [saldos, articulosCubierta, cubiertas] = await Promise.all([
    prisma.stockArticulo.groupBy({ by: ["articuloId"], _sum: { cantidad: true } }),
    prisma.articulo.findMany({ where: { tipo: "CUBIERTA" }, select: { id: true, medida: true } }),
    prisma.cubierta.findMany({ where: { estado: "STOCK" }, select: { articuloId: true, medida: true } }),
  ]);
  const m = new Map<number, Decimal>();
  for (const s of saldos) m.set(s.articuloId, new Decimal(s._sum.cantidad?.toString() ?? 0));
  for (const a of articulosCubierta) {
    const n = cubiertas.filter((c) => c.articuloId === a.id || (!c.articuloId && a.medida && c.medida === a.medida)).length;
    m.set(a.id, new Decimal(n));
  }
  return m;
}

/** "¿Qué debemos comprar?": artículos cuyo stock + lo ya pedido no llega al mínimo. */
export async function reposicion() {
  const [articulos, stock, pedido] = await Promise.all([
    prisma.articulo.findMany({ where: { activo: true, stockMinimo: { not: null } }, orderBy: { nombre: "asc" } }),
    stockPorArticulo(),
    pedidoPendientePorArticulo(),
  ]);
  return articulos.flatMap((a) => {
    const s = stock.get(a.id) ?? new Decimal(0), p = pedido.get(a.id) ?? new Decimal(0);
    let sugerido = sugerenciaReposicion(s, p, a.stockMinimo!.toString());
    if (!sugerido) return [];
    if (a.tipo === "CUBIERTA" || a.unidad === "UNIDAD" || a.unidad === "BOLSA") sugerido = sugerido.ceil();
    return [{ articulo: a, stock: s, pedido: p, minimo: new Decimal(a.stockMinimo!.toString()), sugerido }];
  });
}

/** Último precio pagado por artículo (de la orden más reciente no cancelada), para sugerir al cargar una orden nueva. */
export async function ultimosPrecios(): Promise<Map<number, { precio: string; alicuota: string; moneda: string }>> {
  const items = await prisma.itemOrdenCompra.findMany({ where: { orden: { estado: { not: "CANCELADA" } } }, orderBy: [{ orden: { fecha: "desc" } }, { id: "desc" }], select: { articuloId: true, precioUnitario: true, alicuotaIva: true, moneda: true } });
  const m = new Map<number, { precio: string; alicuota: string; moneda: string }>();
  for (const i of items) if (!m.has(i.articuloId)) m.set(i.articuloId, { precio: i.precioUnitario.toString(), alicuota: i.alicuotaIva.toString(), moneda: i.moneda });
  return m;
}
