// Cuenta corriente de choferes (FB-030). Saldo = lo que se le debe al chofer:
//   + liquidaciones revisadas, aprobadas o pagadas (FB-034) y ajustes a favor
//   − adelantos, ajustes en contra y pagos.
// Se paga eligiendo qué liquidaciones y ajustes pagar y qué adelantos descontar: queda una orden de pago numerada
// (talonario PAGO_CHOFER) con su PDF. Nada se borra: ajustes y órdenes de pago se anulan con motivo.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { siguienteNumero, numeroComprobante } from "../talonarios";
import { numeroLiquidacion } from "../liquidaciones";
import { pesos } from "../formato";

const d = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());

/** Liquidaciones que cuentan en la cuenta corriente y las que se pueden pagar (FB-034: también las revisadas). */
export const LIQ_EN_CUENTA = ["REVISADA", "APROBADA", "PAGADA"];
// Solo se pagan las liquidaciones APROBADAS (FB-040); las revisadas ya figuran en la cuenta a la espera de aprobación.
export const LIQ_A_PAGAR = ["APROBADA"];

export const MEDIOS_PAGO_CHOFER = ["Transferencia", "Efectivo", "Cheque", "Otro"];

export interface MovimientoCC {
  clave: string;
  fecha: Date;
  tipo: "LIQUIDACION" | "AJUSTE_FAVOR" | "AJUSTE_CONTRA" | "ADELANTO" | "PAGO";
  comprobante: string;
  descripcion: string;
  href?: string;
  importe: Decimal; // + a favor del chofer, − en contra
  saldo: Decimal;
  anulado?: boolean;
}

/** Extracto de la cuenta corriente con saldo acumulado (y el saldo anterior al período, si se filtra). */
export async function extractoChofer(choferId: number, desde?: Date | null, hasta?: Date | null) {
  const [liqs, adelantos, ajustes, pagos] = await Promise.all([
    prisma.liquidacion.findMany({ where: { choferId, estado: { in: LIQ_EN_CUENTA } } }),
    prisma.adelantoChofer.findMany({ where: { choferId, anulado: false, liquidacionId: null } }),
    prisma.ajusteChofer.findMany({ where: { choferId, anulado: false } }),
    prisma.pagoChofer.findMany({ where: { choferId, anulado: false }, include: { items: { where: { tipo: ITEM_A_CUENTA } } } }),
  ]);
  const movs: Omit<MovimientoCC, "saldo">[] = [];
  for (const l of liqs) {
    movs.push({ clave: `l${l.id}`, fecha: l.hasta, tipo: "LIQUIDACION", comprobante: numeroLiquidacion(l.numero), descripcion: `Liquidación del ${fmt(l.desde)} al ${fmt(l.hasta)}`, href: `/liquidaciones/${l.id}`, importe: d(l.total) });
    // Liquidaciones pagadas antes de la cuenta corriente (sin orden de pago): su pago también cuenta
    if (l.estado === "PAGADA" && !l.pagoId) movs.push({ clave: `lp${l.id}`, fecha: l.fechaPago ?? l.hasta, tipo: "PAGO", comprobante: numeroLiquidacion(l.numero), descripcion: `Pago de la liquidación${l.medioPago ? ` (${l.medioPago})` : ""}`, href: `/liquidaciones/${l.id}`, importe: d(l.total).neg() });
  }
  for (const a of adelantos) movs.push({ clave: `a${a.id}`, fecha: a.fecha, tipo: "ADELANTO", comprobante: numeroComprobante("ADELANTO", a.numero), descripcion: a.concepto, importe: d(a.importe).neg() });
  for (const j of ajustes) movs.push({ clave: `j${j.id}`, fecha: j.fecha, tipo: j.tipo === "A_FAVOR" ? "AJUSTE_FAVOR" : "AJUSTE_CONTRA", comprobante: numeroComprobante("AJUSTE_CHOFER", j.numero), descripcion: j.concepto, importe: j.tipo === "A_FAVOR" ? d(j.importe) : d(j.importe).neg() });
  for (const p of pagos) {
    // Lo pagado de más (FB-087) ya figura como su adelanto: el pago cuenta solo por lo que canceló
    const aCuenta = p.items.reduce((s, i) => s.add(d(i.importe)), new Decimal(0));
    movs.push({ clave: `p${p.id}`, fecha: p.fecha, tipo: "PAGO", comprobante: numeroComprobante("PAGO_CHOFER", p.numero), descripcion: `Orden de pago (${p.medio})${aCuenta.gt(0) ? ` · se pagó ${pesos(p.total)}` : ""}`, href: `/pagos-choferes/${p.id}`, importe: d(p.total).sub(aCuenta).neg() });
  }
  movs.sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.clave.localeCompare(b.clave));
  let saldo = new Decimal(0), saldoAnterior = new Decimal(0);
  const lista: MovimientoCC[] = [];
  for (const m of movs) {
    saldo = saldo.add(m.importe);
    if (desde && m.fecha < desde) { saldoAnterior = saldo; continue; }
    if (hasta && m.fecha > hasta) continue;
    lista.push({ ...m, saldo });
  }
  return { movimientos: lista, saldoAnterior, saldo: movs.reduce((a, m) => a.add(m.importe), new Decimal(0)) };
}

const fmt = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");

/** Lo que se puede elegir para pagar: liquidaciones revisadas o aprobadas sin pagar, ajustes y adelantos sin orden de pago. */
export async function pendientesDePago(choferId: number, db: Tx | typeof prisma = prisma) {
  const [liquidaciones, ajustes, adelantos] = await Promise.all([
    db.liquidacion.findMany({ where: { choferId, estado: { in: LIQ_A_PAGAR }, pagoId: null }, orderBy: { hasta: "asc" } }),
    db.ajusteChofer.findMany({ where: { choferId, anulado: false, pagoId: null }, orderBy: { fecha: "asc" } }),
    db.adelantoChofer.findMany({ where: { choferId, anulado: false, liquidacionId: null, pagoId: null }, orderBy: { fecha: "asc" } }),
  ]);
  return { liquidaciones, ajustes, adelantos };
}

/** Saldo y pendientes de todos los choferes activos (listado de cuentas corrientes). */
export async function resumenChoferes() {
  const choferes = await prisma.chofer.findMany({ where: { activo: true }, orderBy: [{ apellido: "asc" }, { nombre: "asc" }] });
  return Promise.all(choferes.map(async (c) => {
    const [e, p] = await Promise.all([extractoChofer(c.id), pendientesDePago(c.id)]);
    return { chofer: c, saldo: e.saldo, liquidacionesAPagar: p.liquidaciones.length, adelantosSinDescontar: p.adelantos.length };
  }));
}

/** Viajes finalizados del chofer que todavía no están en ninguna liquidación (para «Hacer la liquidación»). */
export async function pendienteDeLiquidar(choferId: number) {
  const viajes = await prisma.viaje.findMany({ where: { choferId, estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null }, orderBy: { fecha: "asc" }, select: { id: true, fecha: true, comisionImporte: true } });
  const enCurso = await prisma.liquidacion.findMany({ where: { choferId, estado: { in: ["BORRADOR", "REVISADA"] } }, orderBy: { numero: "asc" } });
  return {
    viajes: viajes.length, desde: viajes[0]?.fecha ?? null, hasta: viajes.at(-1)?.fecha ?? null,
    comisionEstimada: viajes.reduce((a, v) => a.add(d(v.comisionImporte)), new Decimal(0)),
    borradores: enCurso.filter((l) => l.estado === "BORRADOR"),
    revisadas: enCurso.filter((l) => l.estado === "REVISADA"), // esperan la aprobación para poder pagarse (FB-040)
  };
}

/** A qué va el ajuste en el estado de resultados de camiones (FB-102). Sin valor = sin clasificar (no va). */
export const IMPUTACIONES_AJUSTE: Record<string, string> = { LIQUIDACION: "Liquidación del chofer", GASTO_VIAJE: "Gastos de viaje", NINGUNA: "No va al resultado" };

export async function crearAjuste(a: { choferId: number; fecha: Date; tipo: string; concepto: string; importe: string; imputacion?: string | null; esDemo?: boolean }, usuarioId: number) {
  if (!["A_FAVOR", "EN_CONTRA"].includes(a.tipo)) throw new Error("Elegí si el ajuste es a favor o en contra del chofer");
  if (a.imputacion && !IMPUTACIONES_AJUSTE[a.imputacion]) throw new Error("Elegí a qué va el ajuste");
  if (!a.concepto.trim()) throw new Error("El concepto es obligatorio");
  if (!(d(a.importe).gt(0))) throw new Error("El importe debe ser mayor a cero");
  return prisma.$transaction(async (tx) => {
    if (!(await tx.chofer.findUnique({ where: { id: a.choferId } }))) throw new Error("Chofer inexistente");
    const x = await tx.ajusteChofer.create({ data: { numero: await siguienteNumero(tx, "AJUSTE_CHOFER"), choferId: a.choferId, fecha: a.fecha, tipo: a.tipo, concepto: a.concepto.trim().slice(0, 300), importe: d(a.importe).toDecimalPlaces(2).toString(), imputacion: a.imputacion || null, usuarioId, esDemo: a.esDemo ?? false } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "cuenta_corriente_choferes", registroId: x.id, despues: x }, tx);
    return x.id;
  });
}

/** Cambia a qué va el ajuste en el resultado (FB-102): no cambia la cuenta corriente, solo el estado de resultados. */
export async function cambiarImputacionAjuste(id: number, imputacion: string | null, usuarioId: number) {
  if (imputacion && !IMPUTACIONES_AJUSTE[imputacion]) throw new Error("Elegí a qué va el ajuste");
  const antes = await prisma.ajusteChofer.findUniqueOrThrow({ where: { id } });
  if (antes.anulado) throw new Error("El ajuste está anulado");
  await prisma.ajusteChofer.update({ where: { id }, data: { imputacion: imputacion || null } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "cuenta_corriente_choferes", registroId: id, antes: { imputacion: antes.imputacion }, despues: { imputacion } });
}

export async function anularAjuste(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) throw new Error("Indicá el motivo de la anulación");
  await prisma.$transaction(async (tx) => {
    const a = await tx.ajusteChofer.findUniqueOrThrow({ where: { id } });
    if (a.anulado) throw new Error("El ajuste ya está anulado");
    if (a.pagoId) throw new Error("El ajuste está en una orden de pago: anulá esa orden de pago primero");
    await tx.ajusteChofer.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "cuenta_corriente_choferes", registroId: id, despues: { motivo } }, tx);
  });
}

export interface EntradaPagoChofer {
  choferId: number; fecha: Date; medio: string; cuentaId?: number | null; observaciones?: string | null;
  liquidacionIds: number[]; ajusteIds: number[]; adelantoIds: number[]; esDemo?: boolean;
  /** Lo que realmente se pagó (FB-087). Vacío = el total de lo elegido; si es más, la diferencia queda a cuenta. */
  montoPagado?: string | null;
}

/** Renglón de la orden de pago con lo pagado de más, que queda como adelanto a descontar en el próximo pago (FB-087). */
export const ITEM_A_CUENTA = "A_CUENTA";

/**
 * Orden de pago: paga las liquidaciones y ajustes elegidos y descuenta los adelantos elegidos. Todo se revalida
 * dentro de la transacción (que sigan pendientes y sean de ese chofer). Si se indica caja o banco, sale de ahí.
 */
export async function crearPagoChofer(e: EntradaPagoChofer, usuarioId: number) {
  const ids = (x: number[]) => [...new Set(x.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const liqIds = ids(e.liquidacionIds), ajIds = ids(e.ajusteIds), adIds = ids(e.adelantoIds);
  if (!liqIds.length && !ajIds.length && !adIds.length) throw new Error("Elegí al menos una liquidación, ajuste o adelanto");
  if (!MEDIOS_PAGO_CHOFER.includes(e.medio)) throw new Error("Medio de pago inválido");
  return prisma.$transaction(async (tx) => {
    const chofer = await tx.chofer.findUnique({ where: { id: e.choferId } });
    if (!chofer) throw new Error("Chofer inexistente");
    const [liqs, ajs, ads] = await Promise.all([
      tx.liquidacion.findMany({ where: { id: { in: liqIds }, choferId: e.choferId, estado: { in: LIQ_A_PAGAR }, pagoId: null } }),
      tx.ajusteChofer.findMany({ where: { id: { in: ajIds }, choferId: e.choferId, anulado: false, pagoId: null } }),
      tx.adelantoChofer.findMany({ where: { id: { in: adIds }, choferId: e.choferId, anulado: false, liquidacionId: null, pagoId: null } }),
    ]);
    if (liqs.length !== liqIds.length || ajs.length !== ajIds.length || ads.length !== adIds.length) throw new Error("Algo de lo elegido ya no está pendiente (se pagó o anuló mientras tanto): volvé a abrir la cuenta corriente");
    const items = [
      ...liqs.map((l) => ({ tipo: "LIQUIDACION", liquidacionId: l.id, descripcion: `Liquidación ${numeroLiquidacion(l.numero)} (${fmt(l.desde)} al ${fmt(l.hasta)})`, importe: d(l.total) })),
      ...ajs.map((j) => ({ tipo: "AJUSTE", ajusteId: j.id, descripcion: `Ajuste ${numeroComprobante("AJUSTE_CHOFER", j.numero)} ${j.tipo === "A_FAVOR" ? "a favor" : "en contra"}: ${j.concepto}`, importe: j.tipo === "A_FAVOR" ? d(j.importe) : d(j.importe).neg() })),
      ...ads.map((a) => ({ tipo: "ADELANTO", adelantoId: a.id, descripcion: `Adelanto ${numeroComprobante("ADELANTO", a.numero)} del ${fmt(a.fecha)}: ${a.concepto}`, importe: d(a.importe).neg() })),
    ];
    const total = items.reduce((s, i) => s.add(i.importe), new Decimal(0));
    if (total.isNegative()) throw new Error(`Lo elegido da ${total.toFixed(2)} en contra del chofer: no hay nada para pagar (elegí menos adelantos o ajustes en contra)`);
    // FB-087: si se pagó más que lo elegido, la diferencia queda como adelanto (en contra del chofer) para el próximo pago
    const pagado = e.montoPagado?.trim() ? d(e.montoPagado).toDecimalPlaces(2) : total;
    if (!pagado.isFinite() || pagado.isNegative()) throw new Error("Monto pagado inválido");
    if (pagado.lt(total)) throw new Error(`El monto pagado (${pagado.toFixed(2)}) es menor que lo elegido (${total.toFixed(2)}): destildá lo que no se paga ahora`);
    const aCuenta = pagado.sub(total);
    let cuentaId: number | null = null;
    if (e.cuentaId) {
      const c = await tx.cuentaTesoreria.findFirst({ where: { id: e.cuentaId, activo: true } });
      if (!c) throw new Error("Caja o banco inválido");
      cuentaId = c.id;
    }
    const pago = await tx.pagoChofer.create({
      data: {
        numero: await siguienteNumero(tx, "PAGO_CHOFER"), choferId: e.choferId, fecha: e.fecha, medio: e.medio, cuentaId, total: pagado.toString(),
        observaciones: e.observaciones?.trim().slice(0, 500) || null, usuarioId, esDemo: e.esDemo ?? false,
        items: { create: items.map((i) => ({ ...i, importe: i.importe.toString() })) },
      },
    });
    if (aCuenta.gt(0)) {
      const op = numeroComprobante("PAGO_CHOFER", pago.numero);
      const ad = await tx.adelantoChofer.create({ data: { numero: await siguienteNumero(tx, "ADELANTO"), choferId: e.choferId, fecha: e.fecha, importe: aCuenta.toString(), concepto: `Pagado de más en la orden de pago ${op}`, medio: e.medio, usuarioId, esDemo: e.esDemo ?? false } });
      await tx.pagoChoferItem.create({ data: { pagoId: pago.id, tipo: ITEM_A_CUENTA, adelantoId: ad.id, descripcion: `Pagado de más: queda a cuenta del próximo pago (adelanto ${numeroComprobante("ADELANTO", ad.numero)})`, importe: aCuenta.toString() } });
    }
    for (const l of liqs) {
      await tx.liquidacion.update({ where: { id: l.id }, data: { estado: "PAGADA", pagoId: pago.id, fechaPago: e.fecha, medioPago: e.medio } });
      await tx.historialLiquidacion.create({ data: { liquidacionId: l.id, estado: "PAGADA", usuarioId, observacion: `Orden de pago ${numeroComprobante("PAGO_CHOFER", pago.numero)}${l.estado === "REVISADA" ? " (estaba revisada: se da por aprobada al pagarla)" : ""}` } });
    }
    if (ajs.length) await tx.ajusteChofer.updateMany({ where: { id: { in: ajs.map((x) => x.id) } }, data: { pagoId: pago.id } });
    if (ads.length) await tx.adelantoChofer.updateMany({ where: { id: { in: ads.map((x) => x.id) } }, data: { pagoId: pago.id } });
    if (cuentaId && pagado.gt(0)) {
      await tx.movimientoTesoreria.create({ data: { fecha: e.fecha, cuentaId, tipo: "PAGO_CHOFER", importe: pagado.neg().toString(), descripcion: `Orden de pago ${numeroComprobante("PAGO_CHOFER", pago.numero)} · ${chofer.apellido}, ${chofer.nombre}`, referencia: e.medio, pagoChoferId: pago.id, usuarioId, esDemo: e.esDemo ?? false } });
    }
    await auditar({ usuarioId, operacion: "CREAR", modulo: "pagos_choferes", registroId: pago.id, despues: { numero: numeroComprobante("PAGO_CHOFER", pago.numero), chofer: `${chofer.apellido}, ${chofer.nombre}`, total: pagado.toString(), aCuenta: aCuenta.toString(), liquidaciones: liqs.length, ajustes: ajs.length, adelantos: ads.length } }, tx);
    return pago.id;
  });
}

/** Anula la orden de pago: lo pagado vuelve a quedar pendiente y el movimiento de caja/banco se anula. */
export async function anularPagoChofer(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) throw new Error("Indicá el motivo de la anulación");
  await prisma.$transaction(async (tx) => {
    const p = await tx.pagoChofer.findUniqueOrThrow({ where: { id }, include: { liquidaciones: true, items: { where: { tipo: ITEM_A_CUENTA } } } });
    if (p.anulado) throw new Error("La orden de pago ya está anulada");
    // Lo pagado de más (FB-087): su adelanto se anula con la orden, salvo que ya se haya descontado en otro pago
    const adsACuenta = await tx.adelantoChofer.findMany({ where: { id: { in: p.items.map((i) => i.adelantoId).filter((x): x is number => !!x) } }, include: { pago: true } });
    const usado = adsACuenta.find((a) => a.pagoId && !a.pago?.anulado);
    if (usado) throw new Error(`Lo pagado de más en esta orden ya se descontó en la orden de pago ${numeroComprobante("PAGO_CHOFER", usado.pago!.numero)}: anulá esa primero`);
    if (adsACuenta.length) await tx.adelantoChofer.updateMany({ where: { id: { in: adsACuenta.map((a) => a.id) } }, data: { anulado: true } });
    for (const l of p.liquidaciones) {
      await tx.liquidacion.update({ where: { id: l.id }, data: { estado: "APROBADA", pagoId: null, fechaPago: null, medioPago: null } });
      await tx.historialLiquidacion.create({ data: { liquidacionId: l.id, estado: "APROBADA", usuarioId, observacion: `Se anuló la orden de pago ${numeroComprobante("PAGO_CHOFER", p.numero)}` } });
    }
    await tx.ajusteChofer.updateMany({ where: { pagoId: id }, data: { pagoId: null } });
    await tx.adelantoChofer.updateMany({ where: { pagoId: id }, data: { pagoId: null } });
    await tx.movimientoTesoreria.updateMany({ where: { pagoChoferId: id, anulado: false }, data: { anulado: true, motivoAnulacion: `Anulación de la orden de pago: ${motivo.trim()}`.slice(0, 300) } });
    await tx.pagoChofer.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "pagos_choferes", registroId: id, despues: { motivo } }, tx);
  });
}

/**
 * Renglones de una orden de pago para mostrar (FB-072): la fecha de cada comprobante (adelanto, ajuste o
 * liquidación —el último día de su período—) y el detalle sin la fecha repetida («Adelanto A-00017 del 08/07/2026: X»
 * → «Adelanto A-00017: X»). Los importes y textos guardados no cambian.
 */
export async function renglonesDePago<T extends { id: number; descripcion: string; liquidacionId: number | null; ajusteId: number | null; adelantoId: number | null }>(items: T[]) {
  const ids = (k: "liquidacionId" | "ajusteId" | "adelantoId") => items.map((i) => i[k]).filter((x): x is number => !!x);
  const [liqs, ajs, ads] = [
    await prisma.liquidacion.findMany({ where: { id: { in: ids("liquidacionId") } }, select: { id: true, hasta: true } }),
    await prisma.ajusteChofer.findMany({ where: { id: { in: ids("ajusteId") } }, select: { id: true, fecha: true } }),
    await prisma.adelantoChofer.findMany({ where: { id: { in: ids("adelantoId") } }, select: { id: true, fecha: true } }),
  ];
  return items.map((i) => ({
    ...i,
    fecha: (i.liquidacionId ? liqs.find((x) => x.id === i.liquidacionId)?.hasta : i.ajusteId ? ajs.find((x) => x.id === i.ajusteId)?.fecha : i.adelantoId ? ads.find((x) => x.id === i.adelantoId)?.fecha : null) ?? null,
    detalle: i.descripcion.replace(/ del \d{2}\/\d{2}\/\d{4}(?=:)/, ""),
  })).sort((a, b) => (a.fecha?.getTime() ?? Infinity) - (b.fecha?.getTime() ?? Infinity) || a.id - b.id); // en orden de fecha
}
