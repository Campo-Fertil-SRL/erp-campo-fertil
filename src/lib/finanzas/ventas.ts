// Facturación a clientes (facturas, notas de débito y crédito, también desde viajes) y cobranzas con imputación parcial.
import { siguienteNumero } from "../talonarios";
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { numeroViaje } from "../viajes/calculos";
import { parametroNumero } from "../viajes/consultas";
import { LETRAS_VENTA, esTipoComprobante, medioMueveFondos, nombreComprobante, numeroRecibo, totalesComprobante, totalMedios } from "./calculos";
import { ErrorFinanzas, LOCK_VENTAS, bloquear, cuentasActivas, d, fechaDe, leerImputaciones, leerMedios, numero, siguienteNumeroVenta, type Errores, type ImputacionEntrada, type MedioEntrada, type Resultado } from "./comun";

export interface LineaVentaEntrada { descripcion: string; cantidad: string; precioUnitario: string; alicuotaIva: string }
export interface EntradaComprobanteCliente {
  tipo: string;
  letra: string;
  puntoVenta: string;
  numero: string; // vacío = siguiente número
  fecha: string;
  vencimiento: string;
  clienteId: string;
  concepto: string;
  otrosImpuestos: string;
  comprobanteAsociadoId: string;
  viajeIds: string[];
  alicuotaViajes: string;
  lineas: LineaVentaEntrada[];
}

/** Viajes que se pueden facturar a un cliente: finalizados, con importe y todavía sin factura. */
export function viajesFacturables(clienteId: number, tx: Tx | typeof prisma = prisma) {
  return tx.viaje.findMany({
    where: { clienteId, estado: "FINALIZADO", facturaId: null, importe: { gt: 0 }, movimientoInterno: false, cliente: { interno: false } }, // los de la propia empresa no se facturan (FB-053)
    include: { origen: true, destino: true, producto: true },
    orderBy: [{ fecha: "asc" }, { numero: "asc" }],
  });
}

type ViajeFact = { numero: number; fecha: Date; cartaPorte?: string | null; origen: { nombre: string }; destino: { nombre: string }; producto?: { nombre: string } | null; toneladasDestino?: { toString(): string } | null; toneladas?: { toString(): string } | null; tarifaModalidad?: string | null; tarifaValor?: { toString(): string } | null; importe: { toString(): string } };
const fmtN = (x: { toString(): string } | null | undefined) => (x == null ? "" : Number(x.toString()).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
/** Tarifa del cliente como texto: «$ 18.000/t» o «$ 600.000/viaje». */
export const tarifaTexto = (v: Pick<ViajeFact, "tarifaModalidad" | "tarifaValor">) =>
  v.tarifaValor == null ? "" : `$ ${fmtN(v.tarifaValor)}${v.tarifaModalidad === "POR_TONELADA" ? "/t" : v.tarifaModalidad === "POR_VIAJE" ? "/viaje" : v.tarifaModalidad === "POR_KM" ? "/km" : ""}`;
/** Columnas del viaje al facturar (FB-049): CTG/RTO · Origen/Destino · Cant. descarga · Tarifa · Importe sin IVA. */
export const detalleViajeFactura = (v: ViajeFact) => ({
  ctg: v.cartaPorte ?? "", recorrido: `${v.origen.nombre} → ${v.destino.nombre}`,
  descarga: fmtN(v.toneladasDestino ?? v.toneladas), tarifa: tarifaTexto(v), importe: v.importe.toString(),
});

export const descripcionViajeFactura = (v: ViajeFact) => {
  const d = detalleViajeFactura(v);
  return [`Flete ${numeroViaje(v.numero)}`, d.ctg && `CTG/RTO ${d.ctg}`, d.recorrido, d.descarga && `${d.descarga} t`, d.tarifa && `tarifa ${d.tarifa}`].filter(Boolean).join(" · ");
};

export const descripcionViaje = (v: { numero: number; fecha: Date; origen: { nombre: string }; destino: { nombre: string }; producto?: { nombre: string } | null; toneladasDestino?: { toString(): string } | null; toneladas?: { toString(): string } | null }) => {
  const tn = v.toneladasDestino ?? v.toneladas;
  return `Flete ${numeroViaje(v.numero)} del ${v.fecha.toISOString().slice(0, 10).split("-").reverse().join("/")}: ${v.origen.nombre} → ${v.destino.nombre}${v.producto ? ` · ${v.producto.nombre}` : ""}${tn ? ` · ${Number(tn.toString()).toLocaleString("es-AR", { maximumFractionDigits: 2 })} t` : ""}`;
};

/** Facturas y notas de débito emitidas con su saldo pendiente (total − cobranzas imputadas − notas de crédito aplicadas). */
export async function pendientesVenta(filtro: { clienteId?: number; ids?: number[] }, tx: Tx | typeof prisma = prisma) {
  const docs = await tx.comprobanteCliente.findMany({
    where: { estado: "EMITIDO", tipo: { in: ["FACTURA", "NOTA_DEBITO"] }, ...(filtro.clienteId ? { clienteId: filtro.clienteId } : {}), ...(filtro.ids ? { id: { in: filtro.ids } } : {}) },
    include: { imputaciones: { where: { cobranza: { anulada: false } }, select: { importe: true } }, asociados: { where: { estado: "EMITIDO", tipo: "NOTA_CREDITO" }, select: { total: true } }, cliente: { select: { id: true, razonSocial: true } } },
    orderBy: [{ vencimiento: "asc" }, { fecha: "asc" }, { id: "asc" }],
  });
  return docs.map((c) => {
    const cobrado = c.imputaciones.reduce((t, i) => t.add(d(i.importe)), new Decimal(0));
    const acreditado = c.asociados.reduce((t, n) => t.add(d(n.total)), new Decimal(0));
    return { comprobante: c, cobrado, acreditado, pendiente: d(c.total).sub(cobrado).sub(acreditado) };
  });
}

export async function emitirComprobanteCliente(e: EntradaComprobanteCliente, usuarioId: number, esDemo = false): Promise<Resultado> {
  const errores: Errores = {};
  const tipo = e.tipo;
  if (!esTipoComprobante(tipo)) errores.tipo = "Tipo inválido";
  if (!LETRAS_VENTA.includes(e.letra)) errores.letra = "Letra inválida";
  const pv = Number(e.puntoVenta);
  if (!Number.isInteger(pv) || pv < 1 || pv > 99999) errores.puntoVenta = "Punto de venta inválido";
  const nro = e.numero?.trim() ? Number(e.numero) : null;
  if (nro !== null && (!Number.isInteger(nro) || nro < 1 || nro > 99999999)) errores.numero = "Número inválido";
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const venc = e.vencimiento ? fechaDe(e.vencimiento) : null;
  if (e.vencimiento && !venc) errores.vencimiento = "Fecha inválida";
  if (fecha && venc && venc < fecha) errores.vencimiento = "No puede ser anterior a la fecha";
  const clienteId = Number(e.clienteId) || 0;
  const cliente = clienteId ? await prisma.cliente.findFirst({ where: { id: clienteId, activo: true } }) : null;
  if (!cliente) errores.clienteId = "Elegí el cliente";
  const otros = numero(e.otrosImpuestos || "0");
  if (otros === null || d(otros).isNegative()) errores.otrosImpuestos = "Importe inválido";
  const asociadoId = e.comprobanteAsociadoId ? Number(e.comprobanteAsociadoId) : null;

  const viajeIds = [...new Set(e.viajeIds.map(Number).filter(Boolean))];
  if (viajeIds.length && tipo === "NOTA_CREDITO") errores.viajes = "Los viajes se facturan con factura o nota de débito";
  const alicViajes = numero(e.alicuotaViajes || String(await parametroNumero("IVA_FLETES", 21)));
  if (viajeIds.length && (alicViajes === null || d(alicViajes).isNegative() || d(alicViajes).gt(100))) errores.viajes = "IVA de los viajes inválido";

  const lineas = e.lineas.filter((l) => l.descripcion?.trim() || l.cantidad?.trim() || l.precioUnitario?.trim()).map((l, i) => {
    const cant = numero(l.cantidad || "1"), precio = numero(l.precioUnitario), alic = numero(l.alicuotaIva || "21");
    if (!l.descripcion?.trim()) errores[`linea${i}`] = "Falta la descripción";
    else if (!cant || d(cant).lte(0)) errores[`linea${i}`] = "Cantidad inválida";
    else if (precio === null || d(precio).lte(0)) errores[`linea${i}`] = "Precio inválido";
    else if (alic === null || d(alic).isNegative() || d(alic).gt(100)) errores[`linea${i}`] = "IVA inválido";
    return { descripcion: l.descripcion?.trim() ?? "", cantidad: cant ?? "1", precioUnitario: precio ?? "0", alicuotaIva: alic ?? "21", viajeId: null as number | null };
  });
  if (!viajeIds.length && !lineas.length && !Object.keys(errores).length) errores.lineas = "Agregá al menos un concepto o un viaje";
  if (Object.keys(errores).length) return { ok: false, errores };

  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_VENTAS);
      // Viajes: se revalidan dentro de la transacción (un viaje se factura una sola vez).
      const viajes = viajeIds.length ? await tx.viaje.findMany({ where: { id: { in: viajeIds } }, include: { origen: true, destino: true, producto: true, cliente: { select: { interno: true } } } }) : [];
      if (viajes.some((v) => v.cliente.interno || v.movimientoInterno)) throw new ErrorFinanzas({ viajes: "Los viajes de la propia empresa (movimiento interno) no se facturan" });
      const ev: Errores = {};
      for (const vid of viajeIds) {
        const v = viajes.find((x) => x.id === vid);
        if (!v) ev.viajes = "Viaje inexistente";
        else if (v.clienteId !== clienteId) ev.viajes = `${numeroViaje(v.numero)} es de otro cliente`;
        else if (v.estado !== "FINALIZADO") ev.viajes = `${numeroViaje(v.numero)} todavía no está finalizado`;
        else if (v.facturaId) ev.viajes = `${numeroViaje(v.numero)} ya está facturado`;
        else if (d(v.importe).lte(0)) ev.viajes = `${numeroViaje(v.numero)} no tiene tarifa al cliente`;
      }
      if (Object.keys(ev).length) throw new ErrorFinanzas(ev);
      const items = [
        ...viajes.sort((a, b) => a.numero - b.numero).map((v) => ({ descripcion: descripcionViajeFactura(v), cantidad: "1", precioUnitario: v.importe.toString(), alicuotaIva: alicViajes!, viajeId: v.id })),
        ...lineas,
      ];
      const t = totalesComprobante(items, otros!);
      if (t.total.lte(0)) throw new ErrorFinanzas({ lineas: "El total tiene que ser mayor a cero" });

      if (asociadoId) {
        const [asoc] = await pendientesVenta({ ids: [asociadoId] }, tx);
        if (!asoc || asoc.comprobante.clienteId !== clienteId || asoc.comprobante.tipo !== "FACTURA") throw new ErrorFinanzas({ comprobanteAsociadoId: "La factura asociada tiene que ser del mismo cliente y estar emitida" });
        if (tipo === "NOTA_CREDITO" && t.total.gt(asoc.pendiente)) throw new ErrorFinanzas({ comprobanteAsociadoId: `La nota de crédito supera el saldo pendiente de la factura (${asoc.pendiente.toFixed(2)})` });
      }
      const numeroFinal = nro ?? (await siguienteNumeroVenta(tx, tipo, e.letra, pv));
      if (await tx.comprobanteCliente.findFirst({ where: { tipo, letra: e.letra, puntoVenta: pv, numero: numeroFinal } })) throw new ErrorFinanzas({ numero: `Ya existe ${nombreComprobante({ tipo, letra: e.letra, puntoVenta: pv, numero: numeroFinal })}` });
      const vencFinal = venc ?? (tipo === "NOTA_CREDITO" ? null : new Date(fecha!.getTime() + (await parametroNumero("DIAS_VENCIMIENTO_FACTURA", 30)) * 86400000));
      const c = await tx.comprobanteCliente.create({
        data: {
          tipo, letra: e.letra, puntoVenta: pv, numero: numeroFinal, fecha: fecha!, vencimiento: vencFinal, clienteId, concepto: e.concepto.trim() || null,
          subtotal: t.subtotal.toString(), iva: t.iva.toString(), otrosImpuestos: t.otros.toString(), total: t.total.toString(), comprobanteAsociadoId: asociadoId, usuarioId, esDemo,
          items: { create: items.map((it, i) => ({ ...it, subtotal: t.porLinea[i].subtotal.toString() })) },
        },
      });
      if (viajeIds.length) {
        const r = await tx.viaje.updateMany({ where: { id: { in: viajeIds }, facturaId: null }, data: { facturaId: c.id } });
        if (r.count !== viajeIds.length) throw new ErrorFinanzas({ viajes: "Otro usuario facturó alguno de estos viajes; volvé a intentar" });
      }
      await auditar({ usuarioId, operacion: "EMITIR", modulo: "facturacion", registroId: c.id, despues: { comprobante: nombreComprobante(c), cliente: cliente!.razonSocial, total: c.total.toString(), viajes: viajes.map((v) => numeroViaje(v.numero)) } }, tx);
      return c.id;
    });
    return { ok: true, id };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}

/** Anular: solo si no tiene cobranzas imputadas ni notas asociadas vigentes. Libera los viajes para volver a facturarlos. */
export async function anularComprobanteCliente(id: number, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  return prisma.$transaction(async (tx) => {
    await bloquear(tx, LOCK_VENTAS);
    const c = await tx.comprobanteCliente.findUnique({ where: { id }, include: { imputaciones: { where: { cobranza: { anulada: false } } }, asociados: { where: { estado: "EMITIDO" } } } });
    if (!c) return { ok: false as const, error: "No existe" };
    if (c.estado === "ANULADO") return { ok: false as const, error: "Ya está anulado" };
    if (c.imputaciones.length) return { ok: false as const, error: "Tiene cobranzas imputadas: anulá primero esas cobranzas" };
    if (c.asociados.length) return { ok: false as const, error: "Tiene notas de crédito/débito asociadas: anulalas primero" };
    if (c.cae) return { ok: false as const, error: "Un comprobante autorizado por ARCA no se anula: se emite una nota de crédito" };
    await tx.comprobanteCliente.update({ where: { id }, data: { estado: "ANULADO", motivoAnulacion: motivo.trim() } });
    const liberados = await tx.viaje.updateMany({ where: { facturaId: id }, data: { facturaId: null } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "facturacion", registroId: id, antes: { estado: "EMITIDO" }, despues: { estado: "ANULADO", motivo: motivo.trim(), viajesLiberados: liberados.count } }, tx);
    return { ok: true as const };
  });
}

export interface EntradaCobranza { fecha: string; clienteId: string; observaciones: string; medios: MedioEntrada[]; imputaciones: ImputacionEntrada[] }

/** Cobranza: el total es la suma de los medios; se imputa total o parcialmente a facturas; lo que sobra queda a cuenta. */
export async function registrarCobranza(e: EntradaCobranza, usuarioId: number, esDemo = false): Promise<Resultado> {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const clienteId = Number(e.clienteId) || 0;
  const cliente = clienteId ? await prisma.cliente.findUnique({ where: { id: clienteId } }) : null;
  if (!cliente) errores.clienteId = "Elegí el cliente";
  const medios = leerMedios(e.medios);
  const tm = totalMedios(medios);
  if (!tm.ok) errores.medios = tm.error;
  else if (!(await cuentasActivas(medios.filter((m) => medioMueveFondos(m.medio)).map((m) => m.cuentaId!)))) errores.medios = "Alguna caja o banco no existe o está inactiva";
  const imps = leerImputaciones(e.imputaciones);
  if (imps.some((i) => d(i.importe).lte(0))) errores.imputaciones = "Importe imputado inválido";
  if (tm.ok && imps.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)).gt(tm.total)) errores.imputaciones = "Lo imputado supera el total cobrado";
  if (Object.keys(errores).length || !tm.ok) return { ok: false, errores };

  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_VENTAS);
      const pend = await pendientesVenta({ ids: imps.map((i) => i.comprobanteId) }, tx);
      const ei: Errores = {};
      for (const i of imps) {
        const p = pend.find((x) => x.comprobante.id === i.comprobanteId);
        if (!p || p.comprobante.clienteId !== clienteId) ei[`imp${i.comprobanteId}`] = "Comprobante inválido para este cliente";
        else if (d(i.importe).gt(p.pendiente)) ei[`imp${i.comprobanteId}`] = `${nombreComprobante(p.comprobante)}: el saldo pendiente es ${p.pendiente.toFixed(2)}`;
      }
      if (Object.keys(ei).length) throw new ErrorFinanzas(ei);
      const cob = await tx.cobranza.create({
        data: {
          numero: await siguienteNumero(tx, "COBRANZA"), fecha: fecha!, clienteId, importe: tm.total.toString(), observaciones: e.observaciones.trim() || null, usuarioId, esDemo,
          medios: { create: medios.map((m) => ({ medio: m.medio, importe: m.importe!, cuentaId: medioMueveFondos(m.medio) ? m.cuentaId : null, referencia: m.referencia, fechaDiferida: m.fechaDiferida })) },
          imputaciones: { create: imps.map((i) => ({ comprobanteId: i.comprobanteId, importe: i.importe! })) },
        },
      });
      for (const m of medios.filter((x) => medioMueveFondos(x.medio))) {
        await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: m.cuentaId!, tipo: "COBRANZA", importe: m.importe!, descripcion: `Cobranza ${numeroRecibo(cob.numero)} · ${cliente!.razonSocial}`, referencia: m.referencia, cobranzaId: cob.id, usuarioId, esDemo } });
      }
      await auditar({ usuarioId, operacion: "COBRANZA", modulo: "cobranzas", registroId: cob.id, despues: { recibo: numeroRecibo(cob.numero), cliente: cliente!.razonSocial, importe: tm.total.toString(), imputado: imps } }, tx);
      return cob.id;
    });
    return { ok: true, id };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}

/** Anular una cobranza: libera sus imputaciones (las facturas vuelven a quedar pendientes) y anula sus movimientos de caja/banco. */
export async function anularCobranza(id: number, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  return prisma.$transaction(async (tx) => {
    const c = await tx.cobranza.findUnique({ where: { id } });
    if (!c) return { ok: false as const, error: "No existe" };
    if (c.anulada) return { ok: false as const, error: "Ya está anulada" };
    await tx.cobranza.update({ where: { id }, data: { anulada: true, motivoAnulacion: motivo.trim() } });
    await tx.movimientoTesoreria.updateMany({ where: { cobranzaId: id }, data: { anulado: true, motivoAnulacion: `Cobranza anulada: ${motivo.trim()}` } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "cobranzas", registroId: id, despues: { motivo: motivo.trim() } }, tx);
    return { ok: true as const };
  });
}

/** Imputa a facturas el saldo a cuenta (no imputado) de una cobranza ya registrada. */
export async function imputarCobranza(cobranzaId: number, imputaciones: ImputacionEntrada[], usuarioId: number): Promise<Resultado> {
  const imps = leerImputaciones(imputaciones);
  if (!imps.length || imps.some((i) => d(i.importe).lte(0))) return { ok: false, errores: { imputaciones: "Indicá cuánto imputar a cada comprobante" } };
  try {
    await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_VENTAS);
      const c = await tx.cobranza.findUnique({ where: { id: cobranzaId }, include: { imputaciones: true } });
      if (!c || c.anulada) throw new ErrorFinanzas({ imputaciones: "La cobranza no existe o está anulada" });
      const libre = d(c.importe).sub(c.imputaciones.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)));
      if (imps.reduce((t, i) => t.add(d(i.importe)), new Decimal(0)).gt(libre)) throw new ErrorFinanzas({ imputaciones: `El saldo a cuenta de la cobranza es ${libre.toFixed(2)}` });
      const pend = await pendientesVenta({ ids: imps.map((i) => i.comprobanteId) }, tx);
      for (const i of imps) {
        const p = pend.find((x) => x.comprobante.id === i.comprobanteId);
        if (!p || p.comprobante.clienteId !== c.clienteId) throw new ErrorFinanzas({ [`imp${i.comprobanteId}`]: "Comprobante inválido para este cliente" });
        if (d(i.importe).gt(p.pendiente)) throw new ErrorFinanzas({ [`imp${i.comprobanteId}`]: `${nombreComprobante(p.comprobante)}: el saldo pendiente es ${p.pendiente.toFixed(2)}` });
      }
      await tx.imputacionCobranza.createMany({ data: imps.map((i) => ({ cobranzaId, comprobanteId: i.comprobanteId, importe: i.importe! })) });
      await auditar({ usuarioId, operacion: "IMPUTAR", modulo: "cobranzas", registroId: cobranzaId, despues: { imputado: imps } }, tx);
    });
    return { ok: true, id: cobranzaId };
  } catch (err) {
    if (err instanceof ErrorFinanzas) return { ok: false, errores: err.errores };
    throw err;
  }
}
