// FB-350: sueldos: Plus del mes, lo que falta pagar, pagos (totales o parciales, a uno o a varios) desde las cajas,
// adelantos que se descuentan del mes, y el costo por área. Los choferes («solo banco») no se pagan ni suman costo acá.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { LOCK_TESORERIA, bloquear, d, fechaDe, numero } from "../finanzas/comun";
import { AREAS_SUELDO, etiquetaPeriodo, periodoAnterior, periodoValido } from "./tipos";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Plus del mes = Plus del mes anterior × (1 + % del convenio del mes), redondeado a centavos. */
export const plusDelMes = (anterior: Decimal.Value, porcentaje: Decimal.Value) => new Decimal(anterior).mul(new Decimal(1).add(new Decimal(porcentaje).div(100))).toDecimalPlaces(2);

/**
 * Calcula el Plus de las líneas de un mes (las que no se cargaron a mano, o todas con `forzar`): toma el Plus del mismo
 * empleado en el mes anterior de esa empresa y el % de su gremio en el mes. Sin mes anterior queda en 0 (se carga a mano).
 */
export async function calcularPlusLineas(tx: Tx, periodoId: number, forzar: boolean) {
  const per = await tx.periodoSueldo.findUniqueOrThrow({ where: { id: periodoId }, include: { lineas: true } });
  const ant = await tx.periodoSueldo.findUnique({ where: { razonSocialId_periodo: { razonSocialId: per.razonSocialId, periodo: periodoAnterior(per.periodo) } }, include: { lineas: true } });
  const pcts = await tx.porcentajeConvenio.findMany({ where: { periodo: per.periodo } });
  for (const l of per.lineas) {
    if (l.plusManual && !forzar) continue;
    const previa = ant?.lineas.find((x) => x.empleadoId === l.empleadoId);
    if (!previa) { if (!l.plusManual) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plusAnterior: null, porcentajePlus: null } }); continue; }
    const pct = pcts.find((p) => p.gremio === (l.gremio ?? ""))?.porcentaje ?? new Decimal(0);
    await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: plusDelMes(previa.plus.toString(), pct.toString()).toString(), plusAnterior: previa.plus, porcentajePlus: pct, plusManual: false } });
  }
}

/** Recalcula el Plus del mes (los cargados a mano también, si se pide). */
export async function recalcularPlus(periodoId: number, incluirManuales: boolean, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    await calcularPlusLineas(tx, periodoId, incluirManuales);
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: periodoId, despues: { recalcularPlus: true, incluirManuales } }, tx);
  });
}

/** Cargar el Plus de un empleado a mano (queda marcado como manual: no se recalcula solo). */
export async function cargarPlus(lineaId: number, valor: string, usuarioId: number): Promise<R> {
  const v = numero(valor);
  if (v === null || d(v).lt(0) || d(v).decimalPlaces() > 2) return { ok: false, error: "Plus inválido" };
  const l = await prisma.sueldoEmpleado.findUnique({ where: { id: lineaId } });
  if (!l) return { ok: false, error: "No existe" };
  const pagado = await pagadoLinea(prisma, lineaId);
  const adel = await adelantosLinea(prisma, l.empleadoId, (await prisma.periodoSueldo.findUniqueOrThrow({ where: { id: l.periodoId } })).periodo);
  if (d(l.neto).add(v).sub(adel).lt(pagado)) return { ok: false, error: "Con ese Plus lo pagado supera lo que corresponde pagar" };
  await prisma.$transaction(async (tx) => {
    await tx.sueldoEmpleado.update({ where: { id: lineaId }, data: { plus: v, plusManual: true } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: l.periodoId, antes: { lineaId, plus: l.plus.toString() }, despues: { lineaId, plus: v } }, tx);
  });
  return { ok: true };
}

const pagadoLinea = async (db: Tx | typeof prisma, lineaId: number) => d((await db.pagoSueldoItem.aggregate({ where: { sueldoEmpleadoId: lineaId, pago: { anulado: false } }, _sum: { importe: true } }))._sum.importe);
const adelantosLinea = async (db: Tx | typeof prisma, empleadoId: number, periodo: string) => d((await db.adelantoSueldo.aggregate({ where: { empleadoId, periodo, anulado: false }, _sum: { importe: true } }))._sum.importe);

/** Detalle de un mes: por empleado, lo del contador, el Plus, los adelantos, lo pagado y lo que falta. */
export async function detallePeriodo(periodoId: number) {
  const per = await prisma.periodoSueldo.findUnique({ where: { id: periodoId }, include: { razonSocial: true, lineas: { include: { empleado: true, pagos: { where: { pago: { anulado: false } }, include: { pago: true } } } } } });
  if (!per) return null;
  const adel = await prisma.adelantoSueldo.findMany({ where: { periodo: per.periodo, anulado: false, empleado: { razonSocialId: per.razonSocialId } } });
  const filas = per.lineas.map((l) => {
    const adelantos = adel.filter((a) => a.empleadoId === l.empleadoId).reduce((s, a) => s.add(d(a.importe)), new Decimal(0));
    const pagado = l.pagos.reduce((s, p) => s.add(d(p.importe)), new Decimal(0));
    const aPagar = l.soloBanco ? new Decimal(0) : d(l.neto).add(d(l.plus)).sub(adelantos);
    const saldo = aPagar.sub(pagado);
    const estado = l.soloBanco ? "SOLO_BANCO" : saldo.lte(0) ? "PAGADO" : pagado.gt(0) ? "PARCIAL" : "PENDIENTE";
    return { l, adelantos, pagado, aPagar, saldo, estado };
  }).sort((a, b) => Number(a.l.soloBanco) - Number(b.l.soloBanco) || (a.l.empleado.legajo ?? "").localeCompare(b.l.empleado.legajo ?? "") || a.l.empleado.nombre.localeCompare(b.l.empleado.nombre));
  const pagables = filas.filter((f) => !f.l.soloBanco);
  const sum = (k: "adelantos" | "pagado" | "aPagar" | "saldo") => pagables.reduce((s, f) => s.add(f[k]), new Decimal(0));
  const sumL = (k: "neto" | "plus" | "remunerativo" | "noRemunerativo") => pagables.reduce((s, f) => s.add(d(f.l[k])), new Decimal(0));
  return { per, filas, totales: { neto: sumL("neto"), plus: sumL("plus"), adelantos: sum("adelantos"), aPagar: sum("aPagar"), pagado: sum("pagado"), saldo: sum("saldo"), costo: sumL("remunerativo").add(sumL("noRemunerativo")).add(sumL("plus")) } };
}

/** Listado de meses importados (por empresa), con sus totales. */
export async function listadoPeriodos(razonSocialId?: number) {
  const pers = await prisma.periodoSueldo.findMany({ where: razonSocialId ? { razonSocialId } : {}, orderBy: [{ periodo: "desc" }, { razonSocialId: "asc" }], select: { id: true } });
  return (await Promise.all(pers.map((p) => detallePeriodo(p.id)))).filter((x): x is NonNullable<typeof x> => !!x);
}

/**
 * Pago de sueldos (total o parcial; a uno o a varios empleados): un movimiento de caja por el total.
 * Nunca se paga más de lo que falta a cada uno (se revisa dentro de la transacción).
 */
export async function pagarSueldos(e: { fecha: string; cuentaId: string; descripcion?: string; items: { lineaId: number; importe: string }[] }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(e.fecha);
  if (!fecha) return { ok: false, error: "Fecha inválida" };
  const cuentaId = Number(e.cuentaId);
  const items = e.items.map((i) => ({ lineaId: i.lineaId, importe: numero(i.importe) })).filter((i) => i.importe && d(i.importe).gt(0));
  if (!items.length) return { ok: false, error: "Indicá cuánto se paga" };
  if (items.some((i) => d(i.importe).decimalPlaces() > 2)) return { ok: false, error: "Importe inválido" };
  if (new Set(items.map((i) => i.lineaId)).size !== items.length) return { ok: false, error: "Empleado repetido" };
  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_TESORERIA);
      const cuenta = await tx.cuentaTesoreria.findFirst({ where: { id: cuentaId, activo: true } });
      if (!cuenta) throw new Error("Elegí la caja o banco");
      const lineas = await tx.sueldoEmpleado.findMany({ where: { id: { in: items.map((i) => i.lineaId) } }, include: { empleado: true, periodoSueldo: { include: { razonSocial: true } } } });
      if (lineas.length !== items.length) throw new Error("Empleado inválido");
      for (const i of items) {
        const l = lineas.find((x) => x.id === i.lineaId)!;
        if (l.soloBanco) throw new Error(`${l.empleado.nombre} es chofer: se paga con su liquidación`);
        const saldo = d(l.neto).add(d(l.plus)).sub(await adelantosLinea(tx, l.empleadoId, l.periodoSueldo.periodo)).sub(await pagadoLinea(tx, l.id));
        if (d(i.importe).gt(saldo)) throw new Error(`${l.empleado.nombre}: se paga $ ${d(i.importe).toFixed(2)} y falta pagar $ ${saldo.toFixed(2)}`);
      }
      const total = items.reduce((s, i) => s.add(d(i.importe)), new Decimal(0));
      const pers = [...new Set(lineas.map((l) => `${etiquetaPeriodo(l.periodoSueldo.periodo)} ${l.periodoSueldo.razonSocial.nombre}`))];
      const desc = e.descripcion?.trim() || `Sueldos ${pers.join(" / ")}: ${lineas.length === 1 ? lineas[0].empleado.nombre : `${lineas.length} empleados`}`;
      const pago = await tx.pagoSueldo.create({ data: { fecha, cuentaId, total: total.toString(), descripcion: desc.slice(0, 300), usuarioId, items: { create: items.map((i) => ({ sueldoEmpleadoId: i.lineaId, importe: i.importe! })) } } });
      await tx.movimientoTesoreria.create({ data: { fecha, cuentaId, tipo: "PAGO_SUELDO", importe: total.neg().toString(), descripcion: desc.slice(0, 300), categoria: "SUELDO", pagoSueldoId: pago.id, usuarioId } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "sueldos", registroId: pago.id, despues: { pagoSueldo: pago, cuenta: cuenta.nombre, items: items.map((i) => ({ empleado: lineas.find((l) => l.id === i.lineaId)!.empleado.nombre, importe: i.importe })) } }, tx);
      return pago.id;
    });
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function anularPagoSueldo(id: number, motivo: string, usuarioId: number): Promise<R> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  const p = await prisma.pagoSueldo.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "No existe" };
  if (p.anulado) return { ok: false, error: "Ya está anulado" };
  await prisma.$transaction(async (tx) => {
    await tx.pagoSueldo.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await tx.movimientoTesoreria.updateMany({ where: { pagoSueldoId: id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "sueldos", registroId: id, despues: { pagoSueldo: id, motivo: motivo.trim() } }, tx);
  });
  return { ok: true };
}

/** Adelanto / vale de sueldo: sale de una caja y se descuenta del sueldo del mes indicado. */
export async function crearAdelantoSueldo(e: { empleadoId: string; fecha: string; periodo: string; importe: string; concepto?: string; cuentaId: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(e.fecha);
  if (!fecha) return { ok: false, error: "Fecha inválida" };
  if (!periodoValido(e.periodo)) return { ok: false, error: "Elegí el mes del sueldo del que se descuenta" };
  const imp = numero(e.importe);
  if (!imp || d(imp).lte(0) || d(imp).decimalPlaces() > 2) return { ok: false, error: "Importe inválido" };
  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_TESORERIA);
      const emp = await tx.empleado.findFirst({ where: { id: Number(e.empleadoId) }, include: { razonSocial: true } });
      if (!emp) throw new Error("Elegí el empleado");
      if (emp.esChofer) throw new Error("Los adelantos de los choferes se cargan en su cuenta corriente");
      const cuenta = await tx.cuentaTesoreria.findFirst({ where: { id: Number(e.cuentaId), activo: true } });
      if (!cuenta) throw new Error("Elegí la caja o banco");
      // Si el mes ya está importado, el adelanto no puede superar lo que falta pagar
      const linea = await tx.sueldoEmpleado.findFirst({ where: { empleadoId: emp.id, periodoSueldo: { periodo: e.periodo } } });
      if (linea) {
        const saldo = d(linea.neto).add(d(linea.plus)).sub(await adelantosLinea(tx, emp.id, e.periodo)).sub(await pagadoLinea(tx, linea.id));
        if (d(imp).gt(saldo)) throw new Error(`Supera lo que falta pagar de ese mes ($ ${saldo.toFixed(2)})`);
      }
      const desc = `Adelanto de sueldo ${etiquetaPeriodo(e.periodo)}: ${emp.nombre} (${emp.razonSocial.nombre})${e.concepto?.trim() ? ` · ${e.concepto.trim()}` : ""}`.slice(0, 300);
      const a = await tx.adelantoSueldo.create({ data: { empleadoId: emp.id, fecha, periodo: e.periodo, importe: imp, concepto: e.concepto?.trim().slice(0, 200) || null, cuentaId: cuenta.id, usuarioId } });
      await tx.movimientoTesoreria.create({ data: { fecha, cuentaId: cuenta.id, tipo: "ADELANTO_SUELDO", importe: d(imp).neg().toString(), descripcion: desc, categoria: "SUELDO", adelantoSueldoId: a.id, usuarioId } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "sueldos", registroId: a.id, despues: { adelantoSueldo: a, empleado: emp.nombre, cuenta: cuenta.nombre } }, tx);
      return a.id;
    });
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function anularAdelantoSueldo(id: number, motivo: string, usuarioId: number): Promise<R> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  const a = await prisma.adelantoSueldo.findUnique({ where: { id } });
  if (!a) return { ok: false, error: "No existe" };
  if (a.anulado) return { ok: false, error: "Ya está anulado" };
  await prisma.$transaction(async (tx) => {
    await tx.adelantoSueldo.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await tx.movimientoTesoreria.updateMany({ where: { adelantoSueldoId: id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "sueldos", registroId: id, despues: { adelantoSueldo: id, motivo: motivo.trim() } }, tx);
  });
  return { ok: true };
}

/** % de aumento de un gremio en un mes (vacío = borrar). */
export async function guardarPorcentajes(periodo: string, valores: Record<string, string>, usuarioId: number): Promise<R> {
  if (!periodoValido(periodo)) return { ok: false, error: "Mes inválido" };
  const leidos: [string, string | null][] = [];
  for (const [g, v] of Object.entries(valores)) {
    const gremio = g.trim().toUpperCase();
    if (!/^[A-Z0-9/-]{1,10}$/.test(gremio)) continue;
    if (!v.trim()) { leidos.push([gremio, null]); continue; }
    const n = numero(v);
    if (n === null || d(n).lt(-100) || d(n).gt(1000) || d(n).decimalPlaces() > 3) return { ok: false, error: `% inválido para ${gremio}` };
    leidos.push([gremio, n]);
  }
  await prisma.$transaction(async (tx) => {
    for (const [gremio, n] of leidos) {
      if (n === null) await tx.porcentajeConvenio.deleteMany({ where: { gremio, periodo } });
      else await tx.porcentajeConvenio.upsert({ where: { gremio_periodo: { gremio, periodo } }, create: { gremio, periodo, porcentaje: n }, update: { porcentaje: n } });
    }
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: null, despues: { porcentajesConvenio: periodo, valores: Object.fromEntries(leidos) } }, tx);
  });
  return { ok: true };
}

/** Ficha del empleado: área, si es chofer (solo banco), banco, CBU, activo. */
export async function editarEmpleado(id: number, x: { area: string; esChofer: boolean; banco?: string; cbu?: string; observaciones?: string; activo: boolean }, usuarioId: number): Promise<R> {
  if (!AREAS_SUELDO[x.area]) return { ok: false, error: "Elegí el área" };
  const cbu = (x.cbu ?? "").replace(/\D/g, "");
  if (cbu && cbu.length !== 22) return { ok: false, error: "El CBU tiene que tener 22 dígitos" };
  const antes = await prisma.empleado.findUnique({ where: { id } });
  if (!antes) return { ok: false, error: "No existe" };
  await prisma.$transaction(async (tx) => {
    const e = await tx.empleado.update({ where: { id }, data: { area: x.area, esChofer: x.esChofer, banco: x.banco?.trim().slice(0, 60) || null, cbu: cbu || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, activo: x.activo } });
    // Si cambia «es chofer», sus meses sin pagos pasan a ser (o dejar de ser) solo banco
    if (antes.esChofer !== x.esChofer) await tx.sueldoEmpleado.updateMany({ where: { empleadoId: id, pagos: { none: { pago: { anulado: false } } } }, data: { soloBanco: x.esChofer } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: id, antes: { empleado: antes }, despues: { empleado: e } }, tx);
  });
  return { ok: true };
}

/**
 * Costo de sueldos por área (remunerativo + no remunerativo + Plus; sin choferes) de los meses del rango
 * (cada mes cuenta en su primer día). Por ahora sin cargas sociales (el resumen del contador no las trae).
 */
export async function costoSueldosPorArea(desde: Date, hasta: Date) {
  const p0 = desde.toISOString().slice(0, 7), p1 = hasta.toISOString().slice(0, 7);
  const lineas = await prisma.sueldoEmpleado.findMany({ where: { soloBanco: false, periodoSueldo: { periodo: { gte: p0, lte: p1 } } }, select: { remunerativo: true, noRemunerativo: true, plus: true, empleado: { select: { area: true } } } });
  const m = new Map<string, Decimal>();
  for (const l of lineas) m.set(l.empleado.area, (m.get(l.empleado.area) ?? new Decimal(0)).add(d(l.remunerativo)).add(d(l.noRemunerativo)).add(d(l.plus)));
  return m;
}
