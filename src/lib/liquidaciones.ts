// Liquidación de choferes por período. Cada viaje y adelanto se liquida UNA sola vez; los renglones
// guardan la base, el valor y la comisión con que se liquidaron; mientras está en Borrador se pueden actualizar
// con los datos cargados después (actualizarMontos); aprobada o pagada ya no cambia.
import { siguienteNumero } from "./talonarios";
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "./db";
import { auditar } from "./auditoria";
import { aforoDe, comisionViaje, numeroViaje, toneladasLiquidables } from "./viajes/calculos";
import { PORCENTAJE_TARIFA, comisionSobreTarifa, comisionVigente, importesViaje, porcentajeChofer } from "./viajes/servicio";
import { calcularImporte } from "./viajes/calculos";

const d = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());

export const ESTADOS_LIQUIDACION = [
  { codigo: "BORRADOR", nombre: "Borrador", color: "gray" },
  { codigo: "REVISADA", nombre: "Revisada", color: "blue" },
  { codigo: "APROBADA", nombre: "Aprobada", color: "purple" },
  { codigo: "PAGADA", nombre: "Pagada", color: "green" },
  { codigo: "ANULADA", nombre: "Anulada", color: "red" },
] as const;
export const infoLiquidacion = (c: string) => ESTADOS_LIQUIDACION.find((e) => e.codigo === c) ?? ESTADOS_LIQUIDACION[0];
export const numeroLiquidacion = (n: number) => `L-${String(n).padStart(5, "0")}`;

const TRANSICIONES: Record<string, string[]> = {
  BORRADOR: ["REVISADA", "ANULADA"],
  REVISADA: ["BORRADOR", "APROBADA", "ANULADA"],
  APROBADA: ["PAGADA", "ANULADA"],
  PAGADA: [],
  ANULADA: [],
};
export const puedePasar = (desde: string, hacia: string) => (TRANSICIONES[desde] ?? []).includes(hacia);

/** Viajes, viáticos y adelantos pendientes de liquidar para un chofer en un período. */
export async function pendientes(db: Tx | typeof prisma, choferId: number, desde: Date, hasta: Date) {
  const viajes = await db.viaje.findMany({
    where: { choferId, estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null, fecha: { gte: desde, lte: hasta } },
    include: { origen: true, destino: true, cliente: true, gastos: { where: { anulado: false, tipo: "VIATICO" } } },
    orderBy: [{ fecha: "asc" }, { numero: "asc" }],
  });
  const adelantos = await db.adelantoChofer.findMany({ where: { choferId, liquidacionId: null, anulado: false, fecha: { lte: hasta } }, orderBy: { fecha: "asc" } });
  return { viajes, adelantos };
}

/**
 * Renglones de la liquidación. Viajes con tarifa de chofer (FB-033): la comisión se aplica ACÁ, con el % de la
 * ficha (pct) sobre el monto del chofer; los viajes anteriores conservan la comisión que traían.
 */
function itemsDe(p: Awaited<ReturnType<typeof pendientes>>, pct: Decimal | null) {
  const items: { tipo: string; viajeId?: number; adelantoId?: number; descripcion: string; fecha?: Date; toneladas?: string; facturacion?: string; base?: string | null; valor?: string | null; importe: string }[] = [];
  for (const v of p.viajes) {
    const nuevo = !!v.tarifaChoferModalidad;
    items.push({
      tipo: "VIAJE", viajeId: v.id, fecha: v.fecha, descripcion: `${numeroViaje(v.numero)} · ${v.origen.nombre} → ${v.destino.nombre} · ${v.cliente.razonSocial}`,
      toneladas: v.toneladas?.toString() ?? "0",
      facturacion: nuevo ? v.importeChofer.toString() : v.importe.toString(),
      base: nuevo ? PORCENTAJE_TARIFA : v.comisionBase ?? (v.comisionPorcentaje ? "FACTURACION" : null),
      valor: nuevo ? pct?.toString() ?? null : v.comisionValor?.toString() ?? v.comisionPorcentaje?.toString() ?? null,
      importe: nuevo ? comisionSobreTarifa(v.importeChofer, pct).toString() : v.comisionImporte.toString(),
    });
    for (const g of v.gastos) items.push({ tipo: "VIATICO", viajeId: v.id, fecha: g.fecha, descripcion: `${numeroViaje(v.numero)}${g.descripcion ? ` · ${g.descripcion}` : ""}`, importe: g.importe.toString() });
  }
  // Los adelantos ya no se descuentan en la liquidación: van a la cuenta corriente del chofer (FB-030)
  return items;
}

/**
 * FB-353: lo que falta liquidar al día de hoy (estimado como lo calcularía una liquidación): la comisión de los viajes
 * finalizados sin liquidar (con el % de la ficha) y sus viáticos, más las liquidaciones en borrador.
 */
export async function estimarSinLiquidar(choferId: number, hoy: Date) {
  const pen = await pendientes(prisma, choferId, new Date(0), hoy);
  const items = itemsDe(pen, await porcentajeChofer(prisma, choferId));
  const suma = (t: string) => items.filter((i) => i.tipo === t).reduce((a, i) => a.add(i.importe), new Decimal(0));
  const borradores = await prisma.liquidacion.findMany({ where: { choferId, estado: "BORRADOR" }, orderBy: { numero: "asc" }, select: { numero: true, total: true } });
  const comision = suma("VIAJE"), viaticos = suma("VIATICO"), enBorrador = borradores.reduce((a, l) => a.add(l.total.toString()), new Decimal(0));
  return { viajes: pen.viajes.length, desde: pen.viajes[0]?.fecha ?? null, hasta: pen.viajes.at(-1)?.fecha ?? null, comision, viaticos, borradores, enBorrador, total: comision.add(viaticos).add(enBorrador) };
}

/** Modalidades con sueldo: el sueldo fijo mensual se suma una vez por liquidación (copia del valor de la ficha). */
export function sueldoDelPeriodo(chofer: { modalidadLiquidacion: string | null; sueldoFijo: Decimal.Value | { toString(): string } | null }, desde: Date, hasta: Date) {
  if (!chofer.modalidadLiquidacion?.startsWith("SUELDO_FIJO") || !chofer.sueldoFijo || d(chofer.sueldoFijo).lte(0)) return null;
  const f = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");
  return { tipo: "SUELDO", fecha: hasta, descripcion: `Sueldo fijo del ${f(desde)} al ${f(hasta)}`, importe: d(chofer.sueldoFijo).toString() };
}

async function recalcular(tx: Tx, id: number) {
  const items = await tx.liquidacionItem.findMany({ where: { liquidacionId: id } });
  const suma = (t: string) => items.filter((i) => i.tipo === t).reduce((a, i) => a.add(d(i.importe)), new Decimal(0));
  const viajes = items.filter((i) => i.tipo === "VIAJE");
  const comision = suma("VIAJE"), sueldo = suma("SUELDO"), viaticos = suma("VIATICO"), adicionales = suma("ADICIONAL"), descuentos = suma("DESCUENTO").abs(), adelantos = suma("ADELANTO").abs();
  await tx.liquidacion.update({
    where: { id },
    data: {
      cantidadViajes: viajes.length,
      toneladas: viajes.reduce((a, i) => a.add(d(i.toneladas)), new Decimal(0)).toString(),
      facturacion: viajes.reduce((a, i) => a.add(d(i.facturacion)), new Decimal(0)).toString(),
      comision: comision.toString(), sueldo: sueldo.toString(), viaticos: viaticos.toString(), adicionales: adicionales.toString(), descuentos: descuentos.toString(), adelantos: adelantos.toString(),
      total: comision.add(sueldo).add(viaticos).add(adicionales).sub(descuentos).sub(adelantos).toString(),
    },
  });
}

export async function crearLiquidacion(p: { choferId: number; desde: Date; hasta: Date; observaciones?: string | null; esDemo?: boolean }, usuarioId: number) {
  if (p.hasta < p.desde) throw new Error("El período es inválido");
  return prisma.$transaction(async (tx) => {
    const chofer = await tx.chofer.findUnique({ where: { id: p.choferId } });
    if (!chofer) throw new Error("Chofer inexistente");
    const pen = await pendientes(tx, p.choferId, p.desde, p.hasta);
    const sueldo = sueldoDelPeriodo(chofer, p.desde, p.hasta);
    if (!pen.viajes.length && !sueldo) throw new Error("No hay viajes finalizados pendientes de liquidar en ese período");
    const pct = await porcentajeChofer(tx, p.choferId);
    const liq = await tx.liquidacion.create({ data: { numero: await siguienteNumero(tx, "LIQUIDACION"), choferId: p.choferId, desde: p.desde, hasta: p.hasta, observaciones: p.observaciones ?? null, usuarioId, esDemo: p.esDemo ?? false } });
    const items = itemsDe(pen, pct);
    await tx.liquidacionItem.createMany({ data: [...(sueldo ? [sueldo] : []), ...items].map((i) => ({ ...i, liquidacionId: liq.id })) });
    await copiarComisionAViajes(tx, items);
    // Marca viajes y adelantos como liquidados (no pueden entrar en otra liquidación)
    const v = await tx.viaje.updateMany({ where: { id: { in: pen.viajes.map((x) => x.id) }, liquidacionId: null }, data: { liquidacionId: liq.id } });
    if (v.count !== pen.viajes.length) throw new Error("Algún viaje fue liquidado al mismo tiempo por otro usuario; volvé a intentar");
    await recalcular(tx, liq.id);
    await tx.historialLiquidacion.create({ data: { liquidacionId: liq.id, estado: "BORRADOR", usuarioId, observacion: "Creación" } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "liquidaciones", registroId: liq.id, despues: { chofer: `${chofer.apellido}, ${chofer.nombre}`, viajes: pen.viajes.length } }, tx);
    return liq.id;
  });
}

/** La comisión aplicada en la liquidación queda también en el viaje (reportes y rentabilidad usan esos números). */
async function copiarComisionAViajes(tx: Tx, items: ReturnType<typeof itemsDe>) {
  for (const i of items) if (i.tipo === "VIAJE" && i.viajeId && i.base === PORCENTAJE_TARIFA) await tx.viaje.update({ where: { id: i.viajeId }, data: { comisionValor: i.valor ?? null, comisionImporte: i.importe } });
}

async function soloBorrador(tx: Tx, id: number) {
  const l = await tx.liquidacion.findUniqueOrThrow({ where: { id } });
  if (l.estado !== "BORRADOR") throw new Error("Solo se puede modificar una liquidación en Borrador");
  return l;
}

/** Suma a la liquidación los viajes del período que quedaron pendientes después de crearla. */
export async function actualizarPendientes(id: number, usuarioId: number) {
  return prisma.$transaction(async (tx) => {
    const l = await soloBorrador(tx, id);
    const pen = await pendientes(tx, l.choferId, l.desde, l.hasta);
    if (!pen.viajes.length) return 0;
    const items = itemsDe(pen, await porcentajeChofer(tx, l.choferId));
    await tx.liquidacionItem.createMany({ data: items.map((i) => ({ ...i, liquidacionId: id })) });
    await copiarComisionAViajes(tx, items);
    await tx.viaje.updateMany({ where: { id: { in: pen.viajes.map((x) => x.id) } }, data: { liquidacionId: id } });
    await recalcular(tx, id);
    await auditar({ usuarioId, operacion: "ACTUALIZAR", modulo: "liquidaciones", registroId: id, despues: { viajesAgregados: pen.viajes.length } }, tx);
    return pen.viajes.length;
  });
}

/**
 * Actualiza una liquidación en Borrador con los datos cargados DESPUÉS de crearla (FB-028): suma los viajes pendientes
 * del período, recalcula la comisión de cada viaje con el % que tiene hoy la ficha del chofer
 * (si no tiene ninguno cargado, se conserva la del viaje), actualiza facturación y toneladas del viaje y el sueldo
 * fijo de la ficha. Cada viaje que cambia queda auditado. Aprobadas y pagadas no se tocan.
 */
export async function actualizarMontos(id: number, usuarioId: number) {
  const agregados = await actualizarPendientes(id, usuarioId);
  return prisma.$transaction(async (tx) => {
    const l = await soloBorrador(tx, id);
    const antes = d(l.total);
    const chofer = await tx.chofer.findUniqueOrThrow({ where: { id: l.choferId } });
    const items = await tx.liquidacionItem.findMany({ where: { liquidacionId: id, tipo: "VIAJE", viajeId: { not: null } } });
    let viajesCambiados = 0;
    const pct = await porcentajeChofer(tx, l.choferId);
    for (const it of items) {
      const v = await tx.viaje.findUnique({ where: { id: it.viajeId! } });
      if (!v) continue;
      if (v.tarifaChoferModalidad) {
        // Monto del chofer con las toneladas actuales y comisión con el % de hoy de la ficha (FB-033)
        const ic = calcularImporte(v.tarifaChoferModalidad, v.tarifaChoferValor?.toString() ?? null, { toneladas: toneladasLiquidables(v.toneladas, v.toneladasDestino, aforoDe(v)) });
        const com = comisionSobreTarifa(ic, pct);
        if (!ic.eq(d(v.importeChofer)) || !com.eq(d(v.comisionImporte)) || (pct?.toString() ?? null) !== (v.comisionValor?.toString() ?? null)) {
          await tx.viaje.update({ where: { id: v.id }, data: { importeChofer: ic.toString(), comisionBase: PORCENTAJE_TARIFA, comisionValor: pct?.toString() ?? null, comisionImporte: com.toString() } });
          await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: v.id, antes: { importeChofer: v.importeChofer.toString(), porcentaje: v.comisionValor?.toString() ?? null, comision: v.comisionImporte.toString() }, despues: { importeChofer: ic.toString(), porcentaje: pct?.toString() ?? null, comision: com.toString(), motivo: `Actualizar montos de la liquidación ${numeroLiquidacion(l.numero)}` } }, tx);
          viajesCambiados++;
        }
        await tx.liquidacionItem.update({ where: { id: it.id }, data: { toneladas: v.toneladas?.toString() ?? "0", facturacion: ic.toString(), base: PORCENTAJE_TARIFA, valor: pct?.toString() ?? null, importe: com.toString() } });
        continue;
      }
      const legado = v.tarifaModalidad === "POR_KM" || v.comisionBase === "KM"; // viajes viejos por km: se conservan
      const vigente = legado ? null : await comisionVigente(tx, { choferId: l.choferId });
      const base = vigente ? vigente.modalidad : v.comisionBase;
      const valor = vigente ? vigente.valor : v.comisionValor?.toString() ?? null;
      const imp = legado ? null : importesViaje({
        toneladas: v.toneladas?.toString() ?? null, toneladasDestino: v.toneladasDestino?.toString() ?? null, toneladasAforo: aforoDe(v),
        clienteModalidad: v.tarifaModalidad, clienteValor: v.tarifaValor?.toString() ?? null,
        fleteroModalidad: v.fleteroModalidad, fleteroValor: v.fleteroValor?.toString() ?? null,
        choferModalidad: base, choferValor: valor,
      });
      // La facturación de un viaje ya facturado o cargada a mano no se cambia
      const importe = imp && !v.importeManual && !v.facturaId ? imp.importe : d(v.importe);
      const comision = imp ? comisionViaje(base, valor, { importe, toneladas: toneladasLiquidables(v.toneladas, v.toneladasDestino, aforoDe(v)) }) : d(v.comisionImporte);
      const cambios = !importe.eq(d(v.importe)) || !comision.eq(d(v.comisionImporte)) || (base ?? null) !== (v.comisionBase ?? null) || (valor === null ? v.comisionValor !== null : !d(valor).eq(d(v.comisionValor ?? "NaN")));
      if (cambios) {
        await tx.viaje.update({ where: { id: v.id }, data: { importe: importe.toString(), comisionBase: base, comisionValor: valor, comisionImporte: comision.toString(), comisionPorcentaje: base === "FACTURACION" ? valor : null } });
        await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: v.id, antes: { facturacion: v.importe.toString(), comisionBase: v.comisionBase, comisionValor: v.comisionValor?.toString() ?? null, comision: v.comisionImporte.toString() }, despues: { facturacion: importe.toString(), comisionBase: base, comisionValor: valor, comision: comision.toString(), motivo: `Actualizar montos de la liquidación ${numeroLiquidacion(l.numero)}` } }, tx);
        viajesCambiados++;
      }
      await tx.liquidacionItem.update({ where: { id: it.id }, data: { toneladas: v.toneladas?.toString() ?? "0", facturacion: importe.toString(), base, valor, importe: comision.toString() } });
    }
    // Sueldo fijo: el de la ficha actual
    await tx.liquidacionItem.deleteMany({ where: { liquidacionId: id, tipo: "SUELDO" } });
    const sueldo = sueldoDelPeriodo(chofer, l.desde, l.hasta);
    if (sueldo) await tx.liquidacionItem.create({ data: { ...sueldo, liquidacionId: id } });
    await recalcular(tx, id);
    const despues = d((await tx.liquidacion.findUniqueOrThrow({ where: { id } })).total);
    await auditar({ usuarioId, operacion: "ACTUALIZAR", modulo: "liquidaciones", registroId: id, antes: { total: antes.toString() }, despues: { total: despues.toString(), viajesRecalculados: viajesCambiados, renglonesAgregados: agregados } }, tx);
    return { agregados, viajesCambiados, antes, despues };
  });
}

export async function agregarItemManual(id: number, i: { tipo: "ADICIONAL" | "DESCUENTO"; descripcion: string; importe: string }, usuarioId: number) {
  if (!["ADICIONAL", "DESCUENTO"].includes(i.tipo)) throw new Error("Tipo inválido");
  if (!i.descripcion.trim()) throw new Error("La descripción es obligatoria");
  const imp = d(i.importe);
  if (imp.lte(0)) throw new Error("El importe debe ser mayor a cero");
  await prisma.$transaction(async (tx) => {
    await soloBorrador(tx, id);
    await tx.liquidacionItem.create({ data: { liquidacionId: id, tipo: i.tipo, descripcion: i.descripcion.trim().slice(0, 200), importe: (i.tipo === "DESCUENTO" ? imp.neg() : imp).toString(), manual: true, fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z") } });
    await recalcular(tx, id);
    await auditar({ usuarioId, operacion: i.tipo, modulo: "liquidaciones", registroId: id, despues: { descripcion: i.descripcion, importe: i.importe } }, tx);
  });
}

/** Quita un renglón (en Borrador). Si es un viaje o adelanto, vuelve a quedar pendiente de liquidar. */
export async function quitarItem(id: number, itemId: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    await soloBorrador(tx, id);
    const it = await tx.liquidacionItem.findFirstOrThrow({ where: { id: itemId, liquidacionId: id } });
    if (it.tipo === "VIAJE" && it.viajeId) {
      await tx.liquidacionItem.deleteMany({ where: { liquidacionId: id, viajeId: it.viajeId } }); // incluye sus viáticos
      await tx.viaje.update({ where: { id: it.viajeId }, data: { liquidacionId: null } });
    } else {
      await tx.liquidacionItem.delete({ where: { id: itemId } });
      if (it.tipo === "ADELANTO" && it.adelantoId) await tx.adelantoChofer.update({ where: { id: it.adelantoId }, data: { liquidacionId: null } });
    }
    await recalcular(tx, id);
    await auditar({ usuarioId, operacion: "QUITAR_ITEM", modulo: "liquidaciones", registroId: id, antes: { item: it.descripcion, importe: it.importe.toString() } }, tx);
  });
}

export async function cambiarEstadoLiquidacion(id: number, nuevo: string, usuarioId: number, extra: { observacion?: string | null; fechaPago?: Date | null; medioPago?: string | null; cuentaId?: number | null } = {}) {
  await prisma.$transaction(async (tx) => {
    const l = await tx.liquidacion.findUniqueOrThrow({ where: { id } });
    if (!puedePasar(l.estado, nuevo)) throw new Error(`No se puede pasar de ${infoLiquidacion(l.estado).nombre} a ${infoLiquidacion(nuevo).nombre}`);
    if (nuevo === "PAGADA" && !extra.fechaPago) throw new Error("Indicá la fecha de pago");
    if (nuevo === "ANULADA" && !extra.observacion?.trim()) throw new Error("Indicá el motivo de la anulación");
    await tx.liquidacion.update({ where: { id }, data: { estado: nuevo, ...(nuevo === "PAGADA" ? { fechaPago: extra.fechaPago, medioPago: extra.medioPago ?? null } : {}) } });
    // Pago desde una caja o banco: genera el movimiento de tesorería (no es un gasto nuevo: el costo del chofer ya está en sus viajes).
    if (nuevo === "PAGADA" && extra.cuentaId) {
      const cuenta = await tx.cuentaTesoreria.findFirst({ where: { id: extra.cuentaId, activo: true } });
      if (!cuenta) throw new Error("Caja o banco inválido");
      const chofer = await tx.chofer.findUniqueOrThrow({ where: { id: l.choferId } });
      if (d(l.total).gt(0)) await tx.movimientoTesoreria.create({ data: { fecha: extra.fechaPago!, cuentaId: cuenta.id, tipo: "LIQUIDACION", importe: d(l.total).neg().toString(), descripcion: `Liquidación ${numeroLiquidacion(l.numero)} · ${chofer.apellido}, ${chofer.nombre}`, referencia: extra.medioPago ?? null, liquidacionId: id, usuarioId, esDemo: l.esDemo } });
    }
    if (nuevo === "ANULADA") {
      // Los viajes y adelantos vuelven a quedar pendientes; los renglones quedan como registro histórico.
      await tx.viaje.updateMany({ where: { liquidacionId: id }, data: { liquidacionId: null } });
      await tx.adelantoChofer.updateMany({ where: { liquidacionId: id }, data: { liquidacionId: null } });
    }
    await tx.historialLiquidacion.create({ data: { liquidacionId: id, estado: nuevo, usuarioId, observacion: extra.observacion?.slice(0, 300) || null } });
    await auditar({ usuarioId, operacion: "CAMBIO_ESTADO", modulo: "liquidaciones", registroId: id, antes: { estado: l.estado }, despues: { estado: nuevo, ...(extra.observacion ? { observacion: extra.observacion } : {}) } }, tx);
  });
}

export async function crearAdelanto(a: { choferId: number; fecha: Date; importe: string; concepto: string; medio?: string | null; esDemo?: boolean }, usuarioId: number) {
  if (d(a.importe).lte(0)) throw new Error("El importe debe ser mayor a cero");
  if (!a.concepto.trim()) throw new Error("El concepto es obligatorio");
  return prisma.$transaction(async (tx) => {
    const x = await tx.adelantoChofer.create({ data: { numero: await siguienteNumero(tx, "ADELANTO"), choferId: a.choferId, fecha: a.fecha, importe: a.importe, concepto: a.concepto.trim().slice(0, 200), medio: a.medio ?? null, usuarioId, esDemo: a.esDemo ?? false } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "adelantos", registroId: x.id, despues: x }, tx);
    return x.id;
  });
}

export async function anularAdelanto(id: number, usuarioId: number, motivo = "") {
  if (!motivo.trim()) throw new Error("Indicá el motivo de la anulación");
  await prisma.$transaction(async (tx) => {
    const a = await tx.adelantoChofer.findUniqueOrThrow({ where: { id } });
    if (a.anulado) throw new Error("El adelanto ya está anulado");
    if (a.liquidacionId) throw new Error("El adelanto ya está incluido en una liquidación: quitalo de esa liquidación primero");
    if (a.pagoId) throw new Error("El adelanto ya se descontó en una orden de pago: anulá esa orden de pago primero");
    // Lo pagado de más en una orden de pago (FB-087) se anula solo anulando esa orden
    if (await tx.pagoChoferItem.findFirst({ where: { adelantoId: id, tipo: "A_CUENTA", pago: { anulado: false } } })) throw new Error("Este adelanto es lo pagado de más en una orden de pago: para anularlo, anulá esa orden de pago");
    await tx.adelantoChofer.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    // FB-282: si salió de una caja, la plata vuelve a la caja (se anula ese egreso)
    await tx.movimientoTesoreria.updateMany({ where: { adelantoId: id, anulado: false }, data: { anulado: true, motivoAnulacion: `Adelanto anulado: ${motivo.trim()}`.slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "adelantos", registroId: id, despues: { motivo: motivo.trim() } }, tx);
  });
}
