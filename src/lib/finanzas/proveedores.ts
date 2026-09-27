// Facturas de proveedores (vinculables a órdenes de compra) y pagos con imputación parcial.
// La factura del proveedor genera deuda; el costo ya lo registran compras/stock, combustible, mantenimiento
// o gastos, por eso acá no se vuelve a cargar como gasto (principio de no duplicación).
import { siguienteNumero } from "../talonarios";
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { numeroOrden } from "../compras/calculos";
import { existeCentroCosto } from "../costos/centros";
import { LETRAS_COMPRA, esTipoComprobante, medioMueveFondos, nombreComprobante, numeroOrdenPago, totalMedios } from "./calculos";
import { ErrorFinanzas, LOCK_COMPRAS_FIN, bloquear, cuentasActivas, d, fechaDe, leerImputaciones, leerMedios, numero, type Errores, type ImputacionEntrada, type MedioEntrada, type Resultado } from "./comun";

export interface EntradaComprobanteProveedor {
  tipo: string;
  letra: string;
  puntoVenta: string;
  numero: string;
  fecha: string;
  vencimiento: string;
  proveedorId: string;
  ordenCompraId: string;
  concepto: string;
  centroCosto: string;
  neto: string;
  iva: string;
  otrosImpuestos: string;
  comprobanteAsociadoId: string;
  /** "1": es un gasto de estructura que no carga ningún otro módulo (honorarios, alquiler, servicios) → entra al estado de resultados. */
  esGasto?: string;
}

/** Facturas y ND registradas con su saldo pendiente (total − pagos imputados − NC asociadas). */
export async function pendientesCompra(filtro: { proveedorId?: number; ids?: number[] }, tx: Tx | typeof prisma = prisma) {
  const docs = await tx.comprobanteProveedor.findMany({
    where: { estado: "REGISTRADO", tipo: { in: ["FACTURA", "NOTA_DEBITO"] }, ...(filtro.proveedorId ? { proveedorId: filtro.proveedorId } : {}), ...(filtro.ids ? { id: { in: filtro.ids } } : {}) },
    include: { imputaciones: { where: { pago: { anulado: false } }, select: { importe: true } }, asociados: { where: { estado: "REGISTRADO", tipo: "NOTA_CREDITO" }, select: { total: true } }, proveedor: { select: { id: true, razonSocial: true } } },
    orderBy: [{ vencimiento: "asc" }, { fecha: "asc" }, { id: "asc" }],
  });
  return docs.map((c) => {
    const pagado = c.imputaciones.reduce((t, i) => t.add(d(i.importe)), new Decimal(0));
    const acreditado = c.asociados.reduce((t, n) => t.add(d(n.total)), new Decimal(0));
    return { comprobante: c, pagado, acreditado, pendiente: d(c.total).sub(pagado).sub(acreditado) };
  });
}

export async function registrarComprobanteProveedor(e: EntradaComprobanteProveedor, usuarioId: number, esDemo = false): Promise<Resultado<{ id: number; advertencia?: string }>> {
  const errores: Errores = {};
  if (!esTipoComprobante(e.tipo)) errores.tipo = "Tipo inválido";
  if (!LETRAS_COMPRA.includes(e.letra)) errores.letra = "Letra inválida";
  const pv = Number(e.puntoVenta), nro = Number(e.numero);
  if (!Number.isInteger(pv) || pv < 0 || pv > 99999) errores.puntoVenta = "Punto de venta inválido";
  if (!Number.isInteger(nro) || nro < 1 || nro > 99999999) errores.numero = "Número inválido";
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const venc = e.vencimiento ? fechaDe(e.vencimiento) : null;
  if (e.vencimiento && !venc) errores.vencimiento = "Fecha inválida";
  if (fecha && venc && venc < fecha) errores.vencimiento = "No puede ser anterior a la fecha";
  const proveedorId = Number(e.proveedorId) || 0;
  const proveedor = proveedorId ? await prisma.proveedor.findUnique({ where: { id: proveedorId } }) : null;
  if (!proveedor) errores.proveedorId = "Elegí el proveedor";
  const neto = numero(e.neto), iva = numero(e.iva || "0"), otros = numero(e.otrosImpuestos || "0");
  if (neto === null || d(neto).isNegative()) errores.neto = "Importe inválido";
  if (iva === null || d(iva).isNegative()) errores.iva = "Importe inválido";
  if (otros === null || d(otros).isNegative()) errores.otrosImpuestos = "Importe inválido";
  for (const [k, v] of [["neto", neto], ["iva", iva], ["otrosImpuestos", otros]] as const) if (v && d(v).decimalPlaces() > 2) errores[k] = "Hasta 2 decimales";
  const centroCosto = e.centroCosto || null;
  if (centroCosto && !(await existeCentroCosto(centroCosto))) errores.centroCosto = "Centro de costo inválido";
  let advertencia: string | undefined;
  const ocId = e.ordenCompraId ? Number(e.ordenCompraId) : null;
  if (ocId && proveedor) {
    const oc = await prisma.ordenCompra.findUnique({ where: { id: ocId }, include: { comprobantes: { where: { estado: "REGISTRADO", tipo: "FACTURA" } } } });
    if (!oc || oc.proveedorId !== proveedorId) errores.ordenCompraId = "La orden de compra es de otro proveedor";
    else if (["BORRADOR", "SOLICITADA", "CANCELADA"].includes(oc.estado)) errores.ordenCompraId = "La orden de compra no está aprobada";
    else if (neto) {
      const facturado = oc.comprobantes.reduce((t, c) => t.add(d(c.neto)), new Decimal(0)).add(e.tipo === "FACTURA" ? d(neto) : 0);
      if (facturado.gt(d(oc.subtotal).add(1))) advertencia = `Lo facturado (neto ${facturado.toFixed(2)}) supera el neto de ${numeroOrden(oc.numero)} (${d(oc.subtotal).toFixed(2)})`;
    }
  }
  const esGasto = e.esGasto === "1" || e.esGasto === "on";
  if (esGasto && ocId) errores.esGasto = "Una factura de una orden de compra no es gasto: lo comprado ya está en stock y se imputa al consumirse";
  if (esGasto && !centroCosto) errores.centroCosto = "Indicá el centro de costo del gasto";
  const total = d(neto ?? 0).add(d(iva ?? 0)).add(d(otros ?? 0));
  if (!Object.keys(errores).length && total.lte(0)) errores.neto = "El total tiene que ser mayor a cero";
  const asociadoId = e.comprobanteAsociadoId ? Number(e.comprobanteAsociadoId) : null;
  if (Object.keys(errores).length) return { ok: false, errores };

  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_COMPRAS_FIN);
      if (await tx.comprobanteProveedor.findFirst({ where: { proveedorId, tipo: e.tipo, letra: e.letra, puntoVenta: pv, numero: nro } }))
        throw new ErrorFinanzas({ numero: `Ya está cargada ${nombreComprobante({ tipo: e.tipo, letra: e.letra, puntoVenta: pv, numero: nro })} de este proveedor` });
      if (asociadoId) {
        const [asoc] = await pendientesCompra({ ids: [asociadoId] }, tx);
        if (!asoc || asoc.comprobante.proveedorId !== proveedorId || asoc.comprobante.tipo !== "FACTURA") throw new ErrorFinanzas({ comprobanteAsociadoId: "La factura asociada tiene que ser del mismo proveedor" });
        if (e.tipo === "NOTA_CREDITO" && total.gt(asoc.pendiente)) throw new ErrorFinanzas({ comprobanteAsociadoId: `La nota de crédito supera el saldo pendiente de la factura (${asoc.pendiente.toFixed(2)})` });
      }
      const c = await tx.comprobanteProveedor.create({
        data: {
          tipo: e.tipo, letra: e.letra, puntoVenta: pv, numero: nro, fecha: fecha!, vencimiento: venc, proveedorId, ordenCompraId: ocId, concepto: e.concepto.trim() || null, centroCosto,
          neto: neto!, iva: iva!, otrosImpuestos: otros!, total: total.toString(), comprobanteAsociadoId: asociadoId, esGasto, usuarioId, esDemo,
        },
      });
      await auditar({ usuarioId, operacion: "REGISTRAR", modulo: "comprobantes_proveedores", registroId: c.id, despues: { comprobante: nombreComprobante(c), proveedor: proveedor!.razonSocial, total: total.toString(), advertencia } }, tx);
      return c.id;
    });
    return { ok: true, id, advertencia };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}

export async function anularComprobanteProveedor(id: number, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  return prisma.$transaction(async (tx) => {
    await bloquear(tx, LOCK_COMPRAS_FIN);
    const c = await tx.comprobanteProveedor.findUnique({ where: { id }, include: { imputaciones: { where: { pago: { anulado: false } } }, asociados: { where: { estado: "REGISTRADO" } } } });
    if (!c) return { ok: false as const, error: "No existe" };
    if (c.estado === "ANULADO") return { ok: false as const, error: "Ya está anulado" };
    if (c.imputaciones.length) return { ok: false as const, error: "Tiene pagos imputados: anulá primero esos pagos" };
    if (c.asociados.length) return { ok: false as const, error: "Tiene notas asociadas: anulalas primero" };
    await tx.comprobanteProveedor.update({ where: { id }, data: { estado: "ANULADO", motivoAnulacion: motivo.trim() } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "comprobantes_proveedores", registroId: id, despues: { motivo: motivo.trim() } }, tx);
    return { ok: true as const };
  });
}

export interface EntradaPago { fecha: string; proveedorId: string; observaciones: string; medios: MedioEntrada[]; imputaciones: ImputacionEntrada[] }

/** Pago: el total es la suma de los medios (las retenciones practicadas no salen de ninguna cuenta); imputación total o parcial. */
export async function registrarPago(e: EntradaPago, usuarioId: number, esDemo = false): Promise<Resultado> {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const proveedorId = Number(e.proveedorId) || 0;
  const proveedor = proveedorId ? await prisma.proveedor.findUnique({ where: { id: proveedorId } }) : null;
  if (!proveedor) errores.proveedorId = "Elegí el proveedor";
  const medios = leerMedios(e.medios);
  const tm = totalMedios(medios);
  if (!tm.ok) errores.medios = tm.error;
  else if (!(await cuentasActivas(medios.filter((m) => medioMueveFondos(m.medio)).map((m) => m.cuentaId!)))) errores.medios = "Alguna caja o banco no existe o está inactiva";
  const imps = leerImputaciones(e.imputaciones);
  if (imps.some((i) => d(i.importe).lte(0))) errores.imputaciones = "Importe imputado inválido";
  if (tm.ok && imps.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)).gt(tm.total)) errores.imputaciones = "Lo imputado supera el total pagado";
  if (Object.keys(errores).length || !tm.ok) return { ok: false, errores };

  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_COMPRAS_FIN);
      const pend = await pendientesCompra({ ids: imps.map((i) => i.comprobanteId) }, tx);
      const ei: Errores = {};
      for (const i of imps) {
        const p = pend.find((x) => x.comprobante.id === i.comprobanteId);
        if (!p || p.comprobante.proveedorId !== proveedorId) ei[`imp${i.comprobanteId}`] = "Comprobante inválido para este proveedor";
        else if (d(i.importe).gt(p.pendiente)) ei[`imp${i.comprobanteId}`] = `${nombreComprobante(p.comprobante)}: el saldo pendiente es ${p.pendiente.toFixed(2)}`;
      }
      if (Object.keys(ei).length) throw new ErrorFinanzas(ei);
      const pago = await tx.pago.create({
        data: {
          numero: await siguienteNumero(tx, "PAGO_PROVEEDOR"), fecha: fecha!, proveedorId, importe: tm.total.toString(), observaciones: e.observaciones.trim() || null, usuarioId, esDemo,
          medios: { create: medios.map((m) => ({ medio: m.medio, importe: m.importe!, cuentaId: medioMueveFondos(m.medio) ? m.cuentaId : null, referencia: m.referencia, fechaDiferida: m.fechaDiferida })) },
          imputaciones: { create: imps.map((i) => ({ comprobanteId: i.comprobanteId, importe: i.importe! })) },
        },
      });
      for (const m of medios.filter((x) => medioMueveFondos(x.medio))) {
        await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: m.cuentaId!, tipo: "PAGO", importe: d(m.importe).neg().toString(), descripcion: `Pago ${numeroOrdenPago(pago.numero)} · ${proveedor!.razonSocial}`, referencia: m.referencia, pagoId: pago.id, usuarioId, esDemo } });
      }
      await auditar({ usuarioId, operacion: "PAGO", modulo: "pagos", registroId: pago.id, despues: { orden: numeroOrdenPago(pago.numero), proveedor: proveedor!.razonSocial, importe: tm.total.toString(), imputado: imps } }, tx);
      return pago.id;
    });
    return { ok: true, id };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}

export async function anularPago(id: number, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  return prisma.$transaction(async (tx) => {
    const p = await tx.pago.findUnique({ where: { id } });
    if (!p) return { ok: false as const, error: "No existe" };
    if (p.anulado) return { ok: false as const, error: "Ya está anulado" };
    await tx.pago.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim() } });
    await tx.movimientoTesoreria.updateMany({ where: { pagoId: id }, data: { anulado: true, motivoAnulacion: `Pago anulado: ${motivo.trim()}` } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "pagos", registroId: id, despues: { motivo: motivo.trim() } }, tx);
    return { ok: true as const };
  });
}

/** Imputa a facturas el saldo a cuenta (no imputado) de un pago ya registrado (anticipos). */
export async function imputarPago(pagoId: number, imputaciones: ImputacionEntrada[], usuarioId: number): Promise<Resultado> {
  const imps = leerImputaciones(imputaciones);
  if (!imps.length || imps.some((i) => d(i.importe).lte(0))) return { ok: false, errores: { imputaciones: "Indicá cuánto imputar a cada comprobante" } };
  try {
    await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_COMPRAS_FIN);
      const p = await tx.pago.findUnique({ where: { id: pagoId }, include: { imputaciones: true } });
      if (!p || p.anulado) throw new ErrorFinanzas({ imputaciones: "El pago no existe o está anulado" });
      const libre = d(p.importe).sub(p.imputaciones.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)));
      if (imps.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)).gt(libre)) throw new ErrorFinanzas({ imputaciones: `El saldo a cuenta del pago es ${libre.toFixed(2)}` });
      const pend = await pendientesCompra({ ids: imps.map((i) => i.comprobanteId) }, tx);
      for (const i of imps) {
        const c = pend.find((x) => x.comprobante.id === i.comprobanteId);
        if (!c || c.comprobante.proveedorId !== p.proveedorId) throw new ErrorFinanzas({ [`imp${i.comprobanteId}`]: "Comprobante inválido para este proveedor" });
        if (d(i.importe).gt(c.pendiente)) throw new ErrorFinanzas({ [`imp${i.comprobanteId}`]: `${nombreComprobante(c.comprobante)}: el saldo pendiente es ${c.pendiente.toFixed(2)}` });
      }
      await tx.imputacionPago.createMany({ data: imps.map((i) => ({ pagoId, comprobanteId: i.comprobanteId, importe: i.importe! })) });
      await auditar({ usuarioId, operacion: "IMPUTAR", modulo: "pagos", registroId: pagoId, despues: { imputado: imps } }, tx);
    });
    return { ok: true, id: pagoId };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}
