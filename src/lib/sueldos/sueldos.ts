// FB-350: sueldos: Plus del mes, lo que falta pagar, pagos (totales o parciales, a uno o a varios) desde las cajas,
// adelantos que se descuentan del mes, y el costo por área. Los choferes («solo banco») no se pagan ni suman costo acá.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { LOCK_TESORERIA, bloquear, d, fechaDe, numero } from "../finanzas/comun";
import { cuitValido, normalizarCuit } from "../validaciones";
import { partesEnPesos } from "./redondeo";
export { partesEnPesos };
import { etiquetaLiquidacion, AREAS_SUELDO, etiquetaPeriodo, periodoAnterior, periodoValido } from "./tipos";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Plus del mes = Plus del mes anterior × (1 + % del convenio del mes), con centavos. FB-480: se redondea el total a
 * pagar (recibo + Plus), no cada parte: lo que se paga sigue en pesos enteros (FB-383).
 */
export const plusDelMes = (anterior: Decimal.Value, porcentaje: Decimal.Value) => new Decimal(anterior).mul(new Decimal(1).add(new Decimal(porcentaje).div(100))).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);


/**
 * Calcula el Plus de las líneas de un mes (las que no se cargaron a mano, o todas con `forzar`): toma el Plus del mismo
 * empleado en el mes anterior de esa empresa y el % del mes del convenio del Plus que tiene en su ficha (sin convenio:
 * 0 %). Sin mes anterior queda en 0 (se carga a mano).
 */
export async function calcularPlusLineas(tx: Tx, periodoId: number, forzar: boolean): Promise<boolean> {
  if (await periodoCerrado(tx, periodoId)) return false; // FB-489: lo ya cerrado (pagado por completo) no se modifica
  const per = await tx.periodoSueldo.findUniqueOrThrow({ where: { id: periodoId }, include: { lineas: { include: { empleado: { select: { convenioPlusId: true, plusBase: true, plusBasePeriodo: true, cobraPlus: true, soloPlus: true, equivalenteAId: true, esVendedor: true, sector: { select: { convenioPlusId: true } } } } } } } });
  if (per.tipo === "SAC") { await calcularSacDelPlus(tx, per.id, forzar); return true; } // FB-478: el SAC lleva la mitad del Plus del mes
  if (per.tipo === "FINAL") return true; // FB-485: en la liquidación final el Plus se carga a mano
  const ant = await tx.periodoSueldo.findUnique({ where: { razonSocialId_periodo_tipo: { razonSocialId: per.razonSocialId, periodo: periodoAnterior(per.periodo), tipo: "MENSUAL" } }, include: { lineas: true } });
  const pcts = await tx.porcentajeConvenio.findMany({ where: { periodo: per.periodo } });
  for (const l of per.lineas) {
    // FB-362: los que no cobran Plus (algunos sueldos fijos) quedan en 0
    if (!l.empleado.cobraPlus) { if (!d(l.plus).isZero() || l.plusManual || l.plusAnterior !== null) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: 0, plusAnterior: null, porcentajePlus: null, plusManual: false } }); continue; }
    if (l.empleado.soloPlus && l.empleado.equivalenteAId) continue; // FB-380: equivalente por L2: el Plus es el monto equivalente
    if (l.plusManual && !forzar) continue;
    // FB-361: sin el mes anterior importado, el Plus base cargado para ese mes en la ficha
    const base = l.empleado.plusBasePeriodo === periodoAnterior(per.periodo) && l.empleado.plusBase !== null ? { plus: l.empleado.plusBase } : undefined;
    const previa = ant?.lineas.find((x) => x.empleadoId === l.empleadoId) ?? base;
    if (!previa) { if (!l.plusManual) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plusAnterior: null, porcentajePlus: null } }); continue; }
    // FB-381: el convenio del Plus del empleado (sin convenio, 0 %); los sectores ya no se usan
    const convenioId = l.empleado.convenioPlusId ?? null;
    // FB-449: a los vendedores, solo si ese mes se marcó que la actualización también les llega
    const fila = pcts.find((p) => p.convenioId === convenioId);
    const pct = fila && !sinVariacionDe(l, l.empleado, fila) ? fila.porcentaje : new Decimal(0); // FB-493
    // FB-375: parte del Plus del mes anterior más su ajuste
    const desde = d(previa.plus).add(d((previa as { ajustePlus?: Decimal.Value | { toString(): string } }).ajustePlus ?? 0));
    await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: plusDelMes(desde.toString(), pct.toString()).toString(), plusAnterior: desde.toString(), porcentajePlus: pct, plusManual: false } });
  }
  await recalcularSacDelMes(tx, per.razonSocialId, per.periodo); // FB-478: el SAC del mismo mes toma la mitad del Plus nuevo
  return true;
}

/** FB-449: la regla: al vendedor no se le aplica la variación del Plus si ese mes el convenio se cargó «sin los vendedores». */
export const sinVariacionPorRegla = (e: { esVendedor: boolean }, fila: { aplicaVendedores: boolean } | undefined) => e.esVendedor && !!fila && !fila.aplicaVendedores;
/** FB-493: lo elegido al importar el mes (sacado o agregado a la lista «sin variación») o, si no, la regla. */
export const sinVariacionDe = (l: { sinVariacion: boolean | null }, e: { esVendedor: boolean }, fila: { aplicaVendedores: boolean } | undefined) => l.sinVariacion ?? sinVariacionPorRegla(e, fila);

/**
 * FB-489: una liquidación está cerrada cuando ya se pagó por completo (nadie tiene saldo y hubo algún pago): los cambios
 * que se hagan después (los % de los convenios, el Plus de un mes anterior, recalcular) no la modifican.
 */
export async function periodoCerrado(db: Tx | typeof prisma, periodoId: number) {
  const per = await db.periodoSueldo.findUnique({ where: { id: periodoId }, include: { lineas: true } });
  if (!per || !per.lineas.length) return false;
  let pagado = false;
  for (const l of per.lineas) {
    const ds = await desgloseDe(db, l, (await llevaAdelantos(db, { empleadoId: l.empleadoId, periodoSueldo: per })) ? per.periodo : null);
    if (ds.saldo.gt(0)) return false;
    if (ds.pagado.gt(0)) pagado = true;
  }
  return pagado;
}

/**
 * FB-478: SAC del Plus: en el SAC aparte («DIC26 SAC»), el Plus de cada empleado es la mitad del Plus del mismo mes
 * (Plus + ajuste del recibo mensual), en pesos enteros. Los que cobran Plus en el mes pero no tienen recibo de SAC
 * (por ejemplo, solo Plus) se agregan con neto 0. Sin el mes importado, queda en 0. Lo cargado a mano se respeta.
 */
async function calcularSacDelPlus(tx: Tx, sacId: number, forzar: boolean) {
  const sac = await tx.periodoSueldo.findUniqueOrThrow({ where: { id: sacId }, include: { lineas: { include: { empleado: { select: { cobraPlus: true } } } } } });
  // FB-490: el último Plus calculado de cada empleado: el del mismo mes o, si ese mes todavía no está, el del último mes importado
  const meses = await tx.periodoSueldo.findMany({ where: { razonSocialId: sac.razonSocialId, tipo: "MENSUAL", periodo: { lte: sac.periodo } }, orderBy: { periodo: "desc" }, take: 12, include: { lineas: { include: { empleado: { select: { cobraPlus: true, esChofer: true } } } } } });
  const mes = meses[0];
  const delMes = new Map<number, (typeof meses)[number]["lineas"][number]>();
  for (const m of meses) for (const l of m.lineas) if (!delMes.has(l.empleadoId)) delMes.set(l.empleadoId, l);
  // los que cobran Plus en el mes y no vinieron en los recibos del SAC
  for (const m of mes?.lineas ?? []) {
    if (m.soloBanco || !m.empleado.cobraPlus || m.empleado.esChofer || sac.lineas.some((x) => x.empleadoId === m.empleadoId)) continue;
    if (d(m.plus).add(d(m.ajustePlus)).lte(0)) continue;
    const n = await tx.sueldoEmpleado.create({ data: { periodoId: sac.id, empleadoId: m.empleadoId, remunerativo: 0, noRemunerativo: 0, retenciones: 0, neto: 0, sinRecibo: true, netoManual: true }, include: { empleado: { select: { cobraPlus: true } } } });
    sac.lineas.push(n);
  }
  for (const l of sac.lineas) {
    if (l.soloBanco) continue;
    if (!l.empleado.cobraPlus) { if (!d(l.plus).isZero() || l.plusManual) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: 0, plusAnterior: null, porcentajePlus: null, plusManual: false } }); continue; }
    if (l.plusManual && !forzar) continue;
    const m = delMes.get(l.empleadoId);
    const base = m ? d(m.plus).add(d(m.ajustePlus)) : null;
    const plus = base ? base.div(2).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0); // FB-480: con centavos (se redondea el total)
    await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: plus.toString(), plusAnterior: base ? base.toString() : null, porcentajePlus: base ? 50 : null, plusManual: false } });
  }
}

/** FB-478: si el Plus del mes cambia, el SAC del mismo mes (si está importado) vuelve a tomar la mitad. */
export async function recalcularSacDelMes(tx: Tx, razonSocialId: number, periodo: string) {
  // FB-490: el SAC toma el último Plus calculado: si cambia un mes, también los SAC posteriores que partan de él
  const sacs = await tx.periodoSueldo.findMany({ where: { razonSocialId, tipo: "SAC", periodo: { gte: periodo } }, orderBy: { periodo: "asc" }, take: 2 });
  for (const sac of sacs) if (!(await periodoCerrado(tx, sac.id))) await calcularSacDelPlus(tx, sac.id, false); // FB-489
}

/** Recalcula el Plus del mes (los cargados a mano también, si se pide). */
export async function recalcularPlus(periodoId: number, incluirManuales: boolean, usuarioId: number): Promise<R> {
  return prisma.$transaction(async (tx) => {
    if (!(await calcularPlusLineas(tx, periodoId, incluirManuales))) return { ok: false as const, error: "Este mes ya está pagado por completo (cerrado): no se recalcula" }; // FB-489
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: periodoId, despues: { recalcularPlus: true, incluirManuales } }, tx);
    return { ok: true as const };
  });
}

/** Cargar el Plus de un empleado a mano (queda marcado como manual: no se recalcula solo). */
export async function cargarPlus(lineaId: number, valor: string, usuarioId: number): Promise<R> {
  const v = numero(valor);
  if (v === null || d(v).lt(0) || d(v).decimalPlaces() > 2) return { ok: false, error: "Plus inválido" };
  const l = await prisma.sueldoEmpleado.findUnique({ where: { id: lineaId }, include: { empleado: { select: { cobraPlus: true } } } });
  if (!l) return { ok: false, error: "No existe" };
  if (!l.empleado.cobraPlus && d(v).gt(0)) return { ok: false, error: "Este empleado no cobra Plus (se cambia en su ficha)" };
  const perL = await prisma.periodoSueldo.findUniqueOrThrow({ where: { id: l.periodoId } });
  const pagado = await pagadoLinea(prisma, lineaId);
  const adel = (await llevaAdelantos(prisma, { empleadoId: l.empleadoId, periodoSueldo: perL })) ? await adelantosLinea(prisma, l.empleadoId, perL.periodo) : new Decimal(0); // FB-485
  if (d(l.neto).add(v).add(d(l.ajustePlus)).sub(adel).lt(pagado)) return { ok: false, error: "Con ese Plus lo pagado supera lo que corresponde pagar" };
  await prisma.$transaction(async (tx) => {
    await tx.sueldoEmpleado.update({ where: { id: lineaId }, data: { plus: v, plusManual: true, ...(l.sinRecibo ? { netoManual: true } : {}) } }); // FB-380: el de un equivalente por L2 ya no se pisa
    if (perL.tipo === "MENSUAL") await recalcularSacDelMes(tx, perL.razonSocialId, perL.periodo); // FB-478
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: l.periodoId, antes: { lineaId, plus: l.plus.toString() }, despues: { lineaId, plus: v } }, tx);
  });
  return { ok: true };
}

const pagadoLinea = async (db: Tx | typeof prisma, lineaId: number) => d((await db.pagoSueldoItem.aggregate({ where: { sueldoEmpleadoId: lineaId, pago: { anulado: false } }, _sum: { importe: true } }))._sum.importe);
/**
 * FB-485: si una liquidación lleva los adelantos del mes del empleado: el SAC nunca; la final sí; la mensual, salvo que
 * el empleado tenga liquidación final ese mes (los adelantos se descuentan de la final).
 */
async function llevaAdelantos(db: Tx | typeof prisma, l: { empleadoId: number; periodoSueldo: { periodo: string; tipo: string } }) {
  if (l.periodoSueldo.tipo === "SAC") return false;
  if (l.periodoSueldo.tipo === "FINAL") return true;
  return !(await db.sueldoEmpleado.findFirst({ where: { empleadoId: l.empleadoId, periodoSueldo: { periodo: l.periodoSueldo.periodo, tipo: "FINAL" } }, select: { id: true } }));
}
const adelantosLinea = async (db: Tx | typeof prisma, empleadoId: number, periodo: string) => d((await db.adelantoSueldo.aggregate({ where: { empleadoId, periodo, anulado: false }, _sum: { importe: true } }))._sum.importe);

/** FB-375: lo que se paga de Plus en el mes = Plus + ajuste del Plus. */
export const plusTotal = (l: { plus: { toString(): string }; ajustePlus?: { toString(): string } | null }) => d(l.plus).add(d(l.ajustePlus ?? 0));

/** FB-419: los adelantos y los pagos van sobre el RECIBO (el neto), sobre el PLUS o sobre los dos (AMBOS, el total del mes). */
export type ConceptoSueldo = "RECIBO" | "PLUS";
export const CONCEPTOS_SUELDO: Record<ConceptoSueldo, string> = { RECIBO: "Recibo", PLUS: "Plus" };
type Parte = { aPagar: Decimal; adelantos: Decimal; pagado: Decimal; saldo: Decimal };

/**
 * FB-419: lo de un empleado en el mes separado en recibo y Plus: a pagar (menos los adelantos de cada uno), pagado y lo
 * que falta. Un adelanto que supera su parte pasa a la otra. Los pagos anteriores (sin concepto) van primero al recibo
 * y lo que sobra al Plus.
 */
export function desgloseLinea(l: { neto: { toString(): string }; plus: { toString(): string }; ajustePlus?: { toString(): string } | null; soloBanco: boolean }, adelantos: { importe: { toString(): string }; sobre: string }[], pagos: { importe: { toString(): string }; concepto: string | null }[]) {
  // FB-481/484: el chofer cobra por recibo el neto − adelantos (lo que se paga de eso se elige en «Pagar ahora»)
  const suma = <T extends { importe: { toString(): string } }>(xs: T[]) => xs.reduce((a, x) => a.add(d(x.importe)), new Decimal(0));
  const baseR = Decimal.max(0, d(l.neto)), baseP = l.soloBanco ? new Decimal(0) : plusTotal(l);
  let adR = suma(adelantos.filter((a) => a.sobre === "RECIBO")), adP = suma(adelantos.filter((a) => a.sobre === "PLUS"));
  // Sobre el total del mes (recibo + Plus): se reparte en proporción a cada parte
  const adT = suma(adelantos.filter((a) => a.sobre !== "RECIBO" && a.sobre !== "PLUS"));
  if (adT.gt(0)) { const aR = baseR.add(baseP).gt(0) ? adT.mul(baseR).div(baseR.add(baseP)) : adT; adR = adR.add(aR); adP = adP.add(adT.sub(aR)); }
  if (adR.gt(baseR)) { adP = adP.add(adR.sub(baseR)); adR = baseR; }
  if (adP.gt(baseP)) { adR = adR.add(adP.sub(baseP)); adP = baseP; }
  // FB-480: el total se redondea una sola vez; el Plus es lo que falta para el total
  const partes = partesEnPesos(baseR.sub(adR), baseP.sub(adP));
  const netR = partes.recibo, netP = partes.plus;
  let pagR = suma(pagos.filter((p) => p.concepto === "RECIBO")), pagP = suma(pagos.filter((p) => p.concepto === "PLUS"));
  const viejos = suma(pagos.filter((p) => p.concepto !== "RECIBO" && p.concepto !== "PLUS"));
  const alRecibo = Decimal.min(viejos, Decimal.max(0, netR.sub(pagR)));
  pagR = pagR.add(alRecibo); pagP = pagP.add(viejos.sub(alRecibo));
  let sR = netR.sub(pagR), sP = netP.sub(pagP);
  if (sR.lt(0)) { sP = sP.add(sR); sR = new Decimal(0); }
  if (sP.lt(0)) { sR = sR.add(sP); sP = new Decimal(0); }
  const recibo: Parte = { aPagar: netR, adelantos: adR, pagado: pagR, saldo: sR }, plus: Parte = { aPagar: netP, adelantos: adP, pagado: pagP, saldo: sP };
  return { recibo, plus, aPagar: netR.add(netP), adelantos: adR.add(adP), pagado: pagR.add(pagP), saldo: sR.add(sP) };
}

/** El desglose de una línea leyendo sus adelantos y pagos (dentro de la transacción que la va a usar). */
/** `periodo` null: liquidación sin adelantos (FB-456: el SAC; los adelantos van contra el recibo mensual). */
async function desgloseDe(db: Tx | typeof prisma, l: { id: number; empleadoId: number; neto: { toString(): string }; plus: { toString(): string }; ajustePlus?: { toString(): string } | null; soloBanco: boolean }, periodo: string | null) {
  const [adelantos, pagos] = await Promise.all([
    periodo === null ? Promise.resolve([]) : db.adelantoSueldo.findMany({ where: { empleadoId: l.empleadoId, periodo, anulado: false }, select: { importe: true, sobre: true } }),
    db.pagoSueldoItem.findMany({ where: { sueldoEmpleadoId: l.id, pago: { anulado: false } }, select: { importe: true, concepto: true } }),
  ]);
  return desgloseLinea(l, adelantos, pagos);
}

/** Costo de un empleado en el mes: costo total del empleador (de los recibos) o, si no está, remunerativo + no remunerativo; + Plus. */
export const costoLinea = (l: { costoEmpleador: Decimal.Value | { toString(): string } | null; remunerativo: { toString(): string }; noRemunerativo: { toString(): string }; plus: { toString(): string }; ajustePlus?: { toString(): string } | null }) =>
  (l.costoEmpleador !== null ? d(l.costoEmpleador) : d(l.remunerativo).add(d(l.noRemunerativo))).add(plusTotal(l));

/** Detalle de un mes: por empleado, lo del contador, el Plus, los adelantos, lo pagado y lo que falta. */
export async function detallePeriodo(periodoId: number) {
  const per = await prisma.periodoSueldo.findUnique({ where: { id: periodoId }, include: { razonSocial: true, lineas: { include: { empleado: true, pagos: { where: { pago: { anulado: false } }, include: { pago: true } } } } } });
  if (!per) return null;
  // FB-456: el SAC no descuenta adelantos (van contra el recibo mensual)
  // FB-485: en el mensual, los adelantos de quien tiene liquidación final ese mes van contra la final
  const conFinal = per.tipo === "MENSUAL" ? (await prisma.sueldoEmpleado.findMany({ where: { periodoSueldo: { razonSocialId: per.razonSocialId, periodo: per.periodo, tipo: "FINAL" } }, select: { empleadoId: true } })).map((x) => x.empleadoId) : [];
  const adel = per.tipo === "SAC" ? [] : await prisma.adelantoSueldo.findMany({ where: { periodo: per.periodo, anulado: false, empleado: { razonSocialId: per.razonSocialId }, empleadoId: { notIn: conFinal } } });
  const filas = per.lineas.map((l) => {
    const adelantosEmp = adel.filter((a) => a.empleadoId === l.empleadoId);
    const adelantos = adelantosEmp.reduce((s, a) => s.add(d(a.importe)), new Decimal(0));
    const pagado = l.pagos.reduce((s, p) => s.add(d(p.importe)), new Decimal(0));
    // FB-419: separado en recibo y Plus (FB-383: sin centavos)
    const ds = desgloseLinea(l, adelantosEmp, l.pagos);
    // FB-481: los choferes también se pagan (lo que va al banco por su recibo) y entran en los totales
    const aPagar = ds.aPagar, saldo = ds.saldo;
    // FB-479: sin nada que pagar ni pagado (ej. el Plus todavía en 0) no es «Pagado»
    const estado = aPagar.lte(0) && pagado.lte(0) ? "SIN_IMPORTE" : saldo.lte(0) ? "PAGADO" : pagado.gt(0) ? "PARCIAL" : "PENDIENTE";
    const pendiente = { recibo: ds.recibo.saldo, plus: ds.plus.saldo };
    const partes = { recibo: ds.recibo.aPagar, plus: ds.plus.aPagar }; // FB-482
    return { l, adelantos, pagado, aPagar, saldo, estado, pendiente, partes };
  }).sort((a, b) => Number(a.l.soloBanco) - Number(b.l.soloBanco) || Number(a.l.sinRecibo) - Number(b.l.sinRecibo) || (a.l.empleado.legajo ?? "").localeCompare(b.l.empleado.legajo ?? "") || a.l.empleado.nombre.localeCompare(b.l.empleado.nombre));
  const pagables = filas; // FB-481: con los choferes
  const sum = (k: "adelantos" | "pagado" | "aPagar" | "saldo") => pagables.reduce((s, f) => s.add(f[k]), new Decimal(0));
  const sumL = (k: "neto" | "plus") => pagables.reduce((s, f) => s.add(k === "plus" ? plusTotal(f.l) : d(f.l[k])), new Decimal(0));
  const choferes = filas.filter((f) => f.l.soloBanco && f.l.contribuciones && d(f.l.contribuciones).gt(0));
  // Cargas de los choferes que efectivamente quedaron como gasto en sus camiones
  const cargadas = choferes.length ? await prisma.gastoFlota.groupBy({ by: ["sueldoEmpleadoId"], where: { sueldoEmpleadoId: { in: choferes.map((f) => f.l.id) } }, _sum: { importe: true } }) : [];
  const cargado = (id: number) => d(cargadas.find((c) => c.sueldoEmpleadoId === id)?._sum.importe ?? 0);
  // FB-389: por qué no se cargó cada uno (no está en Choferes, o está pero sin viajes en el mes ni camión)
  const sinCargar = choferes.filter((f) => cargado(f.l.id).isZero());
  const listaCh = sinCargar.length ? await prisma.chofer.findMany({ select: { id: true, cuil: true, dni: true, nombre: true, apellido: true } }) : [];
  const motivo = (f: (typeof filas)[number]) => { const c = choferDeEmpleado(listaCh, f.l.empleado); return c ? `${f.l.empleado.nombre} (es ${c.apellido}, ${c.nombre} en Choferes: sin viajes en el mes ni camión asignado)` : `${f.l.empleado.nombre} (no lo encuentro en Choferes por CUIL, DNI ni nombre)`; };
  return { per, filas, totales: {
    neto: sumL("neto"), plus: sumL("plus"), adelantos: sum("adelantos"), aPagar: sum("aPagar"), pagado: sum("pagado"), saldo: sum("saldo"),
    costo: filas.filter((f) => !f.l.soloBanco).reduce((s, f) => s.add(costoLinea(f.l)), new Decimal(0)),
    cargasChoferes: choferes.reduce((s, f) => s.add(d(f.l.contribuciones)), new Decimal(0)),
    cargasCargadas: choferes.reduce((s, f) => s.add(cargado(f.l.id)), new Decimal(0)),
    choferesSinCamion: sinCargar.map(motivo),
    conRecibos: per.lineas.some((l) => l.costoEmpleador !== null),
  } };
}

/** Listado de meses importados (por empresa), con sus totales. */
export async function listadoPeriodos(razonSocialId?: number) {
  const pers = await prisma.periodoSueldo.findMany({ where: razonSocialId ? { razonSocialId } : {}, orderBy: [{ periodo: "desc" }, { razonSocialId: "asc" }, { tipo: "asc" }], select: { id: true } });
  return (await Promise.all(pers.map((p) => detallePeriodo(p.id)))).filter((x): x is NonNullable<typeof x> => !!x);
}

/**
 * Pago de sueldos (total o parcial; a uno o a varios empleados): un movimiento de caja por el total.
 * Nunca se paga más de lo que falta a cada uno (se revisa dentro de la transacción).
 */
export async function pagarSueldos(e: { fecha: string; cuentaId: string; descripcion?: string; sobre?: string; items: { lineaId: number; importe: string }[] }, usuarioId: number): Promise<R<{ id: number }>> {
  const fecha = fechaDe(e.fecha);
  if (!fecha) return { ok: false, error: "Fecha inválida" };
  const cuentaId = Number(e.cuentaId);
  const items = e.items.map((i) => ({ lineaId: i.lineaId, importe: numero(i.importe) })).filter((i) => i.importe && d(i.importe).gt(0));
  if (!items.length) return { ok: false, error: "Indicá cuánto se paga" };
  if (items.some((i) => d(i.importe).decimalPlaces() > 2)) return { ok: false, error: "Importe inválido" };
  if (new Set(items.map((i) => i.lineaId)).size !== items.length) return { ok: false, error: "Empleado repetido" };
  // FB-419: sobre qué se paga: el recibo, el Plus o los dos (se reparte en proporción a lo que falta de cada uno)
  const sobre = e.sobre === "RECIBO" || e.sobre === "PLUS" ? e.sobre : e.sobre === "AMBOS" || !e.sobre ? "AMBOS" : null;
  if (!sobre) return { ok: false, error: "Elegí si se paga el recibo, el Plus o los dos" };
  try {
    const id = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_TESORERIA);
      // FB-448: sin caja (vacía): se registra el pago, sin movimiento de tesorería
      const cuenta = cuentaId ? await tx.cuentaTesoreria.findFirst({ where: { id: cuentaId, activo: true } }) : null;
      if (cuentaId && !cuenta) throw new Error("La caja o banco elegida no existe");
      const lineas = await tx.sueldoEmpleado.findMany({ where: { id: { in: items.map((i) => i.lineaId) } }, include: { empleado: true, periodoSueldo: { include: { razonSocial: true } } } });
      if (lineas.length !== items.length) throw new Error("Empleado inválido");
      const partes: { sueldoEmpleadoId: number; importe: string; concepto: ConceptoSueldo }[] = [];
      for (const i of items) {
        const l = lineas.find((x) => x.id === i.lineaId)!;
        const ds = await desgloseDe(tx, l, (await llevaAdelantos(tx, l)) ? l.periodoSueldo.periodo : null); // FB-485
        const imp = d(i.importe);
        const saldo = sobre === "RECIBO" ? ds.recibo.saldo : sobre === "PLUS" ? ds.plus.saldo : ds.saldo;
        if (imp.gt(saldo)) throw new Error(`${l.empleado.nombre}: se paga $ ${imp.toFixed(2)} y falta pagar $ ${Decimal.max(0, saldo).toFixed(2)}${sobre === "RECIBO" ? " del recibo" : sobre === "PLUS" ? " del Plus" : ""}`);
        let r = sobre === "RECIBO" ? imp : sobre === "PLUS" ? new Decimal(0) : imp.mul(ds.recibo.saldo).div(ds.saldo).toDecimalPlaces(imp.isInteger() ? 0 : 2, Decimal.ROUND_HALF_UP);
        r = Decimal.min(r, Decimal.max(0, ds.recibo.saldo), imp);
        if (imp.sub(r).gt(ds.plus.saldo)) r = imp.sub(ds.plus.saldo);
        if (r.gt(0)) partes.push({ sueldoEmpleadoId: l.id, importe: r.toString(), concepto: "RECIBO" });
        if (imp.sub(r).gt(0)) partes.push({ sueldoEmpleadoId: l.id, importe: imp.sub(r).toString(), concepto: "PLUS" });
      }
      const total = items.reduce((s, i) => s.add(d(i.importe)), new Decimal(0));
      const pers = [...new Set(lineas.map((l) => `${etiquetaLiquidacion(l.periodoSueldo)} ${l.periodoSueldo.razonSocial.nombre}`))];
      const desc = e.descripcion?.trim() || `Sueldos ${pers.join(" / ")}: ${lineas.length === 1 ? lineas[0].empleado.nombre : `${lineas.length} empleados`}`;
      const pago = await tx.pagoSueldo.create({ data: { fecha, cuentaId: cuenta?.id ?? null, total: total.toString(), descripcion: desc.slice(0, 300), usuarioId, items: { create: partes } } });
      if (cuenta) await tx.movimientoTesoreria.create({ data: { fecha, cuentaId: cuenta.id, tipo: "PAGO_SUELDO", importe: total.neg().toString(), descripcion: desc.slice(0, 300), categoria: "SUELDO", pagoSueldoId: pago.id, usuarioId } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "sueldos", registroId: pago.id, despues: { pagoSueldo: pago, cuenta: cuenta?.nombre ?? "sin caja", sobre, items: partes.map((i) => ({ empleado: lineas.find((l) => l.id === i.sueldoEmpleadoId)!.empleado.nombre, importe: i.importe, concepto: i.concepto })) } }, tx);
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

type DatosAdelanto = { fecha: string; periodo: string; concepto?: string; cuentaId: string; sobre?: string };

/** Adelanto / vale de sueldo: sale de una caja y se descuenta del sueldo del mes indicado. */
export async function crearAdelantoSueldo(e: DatosAdelanto & { empleadoId: string; importe: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const r = await crearAdelantosSueldo(e, [{ empleadoId: e.empleadoId, importe: e.importe }], usuarioId);
  return r.ok ? { ok: true, id: r.ids[0] } : r;
}

/** FB-360: varios adelantos de una vez (misma fecha, mes, caja y concepto; un importe por empleado).
 *  Se registran todos o ninguno; cada uno con su movimiento de caja (se anulan por separado). */
export async function crearAdelantosSueldo(e: DatosAdelanto, items: { empleadoId: string; importe: string }[], usuarioId: number): Promise<R<{ ids: number[] }>> {
  const fecha = fechaDe(e.fecha);
  if (!fecha) return { ok: false, error: "Fecha inválida" };
  if (!periodoValido(e.periodo)) return { ok: false, error: "Elegí el mes del sueldo del que se descuenta" };
  if (!items.length) return { ok: false, error: "Poné el importe de al menos un empleado" };
  const ids = items.map((i) => Number(i.empleadoId));
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Hay un empleado repetido" };
  // FB-419: se descuenta del recibo, del Plus o del total del mes (los dos, en proporción)
  const sobre: ConceptoSueldo | "AMBOS" | null = !e.sobre || e.sobre === "RECIBO" ? "RECIBO" : e.sobre === "PLUS" ? "PLUS" : e.sobre === "AMBOS" ? "AMBOS" : null;
  if (!sobre) return { ok: false, error: "Elegí si el adelanto va sobre el recibo o sobre el Plus" };
  try {
    const creados = await prisma.$transaction(async (tx) => {
      await bloquear(tx, LOCK_TESORERIA);
      // FB-448: sin caja (vacía): se registra el adelanto, sin movimiento de tesorería
      const cuenta = Number(e.cuentaId) ? await tx.cuentaTesoreria.findFirst({ where: { id: Number(e.cuentaId), activo: true } }) : null;
      if (Number(e.cuentaId) && !cuenta) throw new Error("La caja o banco elegida no existe");
      const out: number[] = [];
      for (const it of items) {
        const emp = await tx.empleado.findFirst({ where: { id: Number(it.empleadoId) }, include: { razonSocial: true } });
        if (!emp) throw new Error("Elegí el empleado");
        const imp = numero(it.importe);
        if (!imp || d(imp).lte(0) || d(imp).decimalPlaces() > 2) throw new Error(`${emp.nombre}: importe inválido`);
        if (emp.esChofer) throw new Error(`${emp.nombre}: los adelantos de los choferes se cargan en su cuenta corriente`);
        // Si el mes ya está importado, el adelanto no puede superar lo que falta pagar
        if (sobre === "PLUS" && !emp.cobraPlus) throw new Error(`${emp.nombre}: no cobra Plus`);
        // FB-485: si tiene liquidación final ese mes, el adelanto va contra la final
        const lineas = await tx.sueldoEmpleado.findMany({ where: { empleadoId: emp.id, periodoSueldo: { periodo: e.periodo, tipo: { in: ["MENSUAL", "FINAL"] } } }, include: { periodoSueldo: { select: { tipo: true } } } });
        const linea = lineas.find((x) => x.periodoSueldo.tipo === "FINAL") ?? lineas[0];
        // FB-486: con la LF todavía pendiente del contador (sin recibo) no hay con qué comparar
        if (linea && !(linea.periodoSueldo.tipo === "FINAL" && linea.sinRecibo)) {
          const ds = await desgloseDe(tx, linea, e.periodo);
          const saldo = sobre === "PLUS" ? ds.plus.saldo : sobre === "AMBOS" ? ds.saldo : ds.recibo.saldo;
          if (d(imp).gt(saldo)) throw new Error(`${emp.nombre}: supera lo que falta pagar ${sobre === "PLUS" ? "del Plus" : sobre === "AMBOS" ? "(recibo + Plus)" : "del recibo"} de ese mes ($ ${Decimal.max(0, saldo).toFixed(2)})`);
        }
        const desc = `Adelanto ${sobre === "PLUS" ? "del Plus" : sobre === "AMBOS" ? "de sueldo y Plus" : "de sueldo"} ${etiquetaPeriodo(e.periodo)}: ${emp.nombre} (${emp.razonSocial.nombre})${e.concepto?.trim() ? ` · ${e.concepto.trim()}` : ""}`.slice(0, 300);
        const a = await tx.adelantoSueldo.create({ data: { empleadoId: emp.id, fecha, periodo: e.periodo, importe: imp, sobre, concepto: e.concepto?.trim().slice(0, 200) || null, cuentaId: cuenta?.id ?? null, usuarioId } });
        if (cuenta) await tx.movimientoTesoreria.create({ data: { fecha, cuentaId: cuenta.id, tipo: "ADELANTO_SUELDO", importe: d(imp).neg().toString(), descripcion: desc, categoria: "SUELDO", adelantoSueldoId: a.id, usuarioId } });
        await auditar({ usuarioId, operacion: "CREAR", modulo: "sueldos", registroId: a.id, despues: { adelantoSueldo: a, empleado: emp.nombre, cuenta: cuenta?.nombre ?? "sin caja" } }, tx);
        out.push(a.id);
      }
      return out;
    });
    return { ok: true, ids: creados };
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

/** % de aumento de cada convenio del Plus en un mes (clave: id del convenio; vacío = borrar). */
export async function guardarPorcentajes(periodo: string, valores: Record<string, string>, usuarioId: number, /** FB-449: convenioId → si también se aplica a los vendedores (sin dato: sí) */ vendedores: Record<string, boolean> = {}): Promise<{ ok: true; recalculados: number; manuales: number; cerrados: number } | { ok: false; error: string }> {
  if (!periodoValido(periodo)) return { ok: false, error: "Mes inválido" };
  const convenios = await prisma.convenioPlus.findMany();
  const leidos: [number, string | null][] = [];
  for (const [k, v] of Object.entries(valores)) {
    const c = convenios.find((x) => x.id === Number(k));
    if (!c) continue;
    if (!v.trim()) { leidos.push([c.id, null]); continue; }
    const n = numero(v);
    if (n === null || d(n).lt(-100) || d(n).gt(1000) || d(n).decimalPlaces() > 3) return { ok: false, error: `% inválido para ${c.nombre}` };
    leidos.push([c.id, n]);
  }
  return prisma.$transaction(async (tx) => {
    for (const [convenioId, n] of leidos) {
      if (n === null) await tx.porcentajeConvenio.deleteMany({ where: { convenioId, periodo } });
      else { const aplicaVendedores = vendedores[String(convenioId)] ?? true; await tx.porcentajeConvenio.upsert({ where: { convenioId_periodo: { convenioId, periodo } }, create: { convenioId, periodo, porcentaje: n, aplicaVendedores }, update: { porcentaje: n, aplicaVendedores } }); }
    }
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: null, despues: { porcentajesConvenio: periodo, valores: Object.fromEntries(leidos.map(([id, n]) => [convenios.find((c) => c.id === id)!.nombre, n])), vendedores } }, tx);
    // FB-488: el Plus de los meses ya importados (ese mes y los siguientes, que parten de él) se recalcula solo;
    // lo cargado a mano se respeta
    const meses = await tx.periodoSueldo.findMany({ where: { tipo: "MENSUAL", periodo: { gte: periodo } }, orderBy: { periodo: "asc" }, select: { id: true } });
    let recalculados = 0, cerrados = 0;
    for (const m of meses) { if (await calcularPlusLineas(tx, m.id, false)) recalculados++; else cerrados++; } // FB-489: los cerrados no
    const manuales = await tx.sueldoEmpleado.count({ where: { plusManual: true, periodoSueldo: { tipo: "MENSUAL", periodo } } });
    return { ok: true as const, recalculados, manuales, cerrados };
  }, { timeout: 120000 });
}

/** Convenios del Plus: crear uno, cambiarle el nombre o activarlo / desactivarlo. */
export async function guardarConvenioPlus(x: { id?: number; nombre: string; activo?: boolean; orden?: string }, usuarioId: number): Promise<R> {
  // FB-371: orden en que se muestran (vacío: no cambia; al crear, al final)
  const orden = x.orden !== undefined && /^\d{1,4}$/.test(x.orden.trim()) ? Number(x.orden.trim()) : undefined;
  const nombre = x.nombre.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!nombre) return { ok: false, error: "Escribí el nombre del convenio" };
  const otro = await prisma.convenioPlus.findFirst({ where: { nombre: { equals: nombre, mode: "insensitive" }, ...(x.id ? { id: { not: x.id } } : {}) } });
  if (otro) return { ok: false, error: `Ya existe el convenio «${otro.nombre}»` };
  const c = x.id ? await prisma.convenioPlus.update({ where: { id: x.id }, data: { nombre, ...(x.activo === undefined ? {} : { activo: x.activo }), ...(orden === undefined ? {} : { orden }) } }) : await prisma.convenioPlus.create({ data: { nombre, orden: orden ?? ((await prisma.convenioPlus.aggregate({ _max: { orden: true } }))._max.orden ?? 0) + 1 } });
  await auditar({ usuarioId, operacion: x.id ? "EDITAR" : "CREAR", modulo: "sueldos", registroId: c.id, despues: { convenioPlus: c } });
  return { ok: true };
}

/** Asignar el convenio del Plus a varios empleados a la vez (null = sin convenio). */
export async function asignarConvenioPlus(empleadoIds: number[], convenioId: number | null, usuarioId: number): Promise<R> {
  if (!empleadoIds.length) return { ok: false, error: "Elegí los empleados" };
  if (convenioId && !(await prisma.convenioPlus.findFirst({ where: { id: convenioId, activo: true } }))) return { ok: false, error: "Convenio inválido" };
  await prisma.$transaction(async (tx) => {
    await tx.empleado.updateMany({ where: { id: { in: empleadoIds } }, data: { convenioPlusId: convenioId } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: null, despues: { asignarConvenioPlus: convenioId, empleados: empleadoIds } }, tx);
  });
  return { ok: true };
}

/** Ficha del empleado: área, si es chofer (solo banco), banco, CBU, activo. */
export async function editarEmpleado(id: number, x: { area: string; esChofer: boolean; /** FB-449 */ esVendedor?: boolean; convenioPlusId?: string; gremio?: string; banco?: string; cbu?: string; observaciones?: string; activo: boolean; sueldoFijo?: string; cobraPlus?: boolean; sectorId?: string; soloPlus?: boolean; centroCosto?: string; equivalenteAId?: string }, usuarioId: number): Promise<R> {
  // FB-380: equivalente al sueldo de otro empleado
  const equivalenteAId = x.equivalenteAId === undefined ? undefined : /^\d+$/.test(x.equivalenteAId) ? Number(x.equivalenteAId) : null;
  if (equivalenteAId === id) return { ok: false, error: "No puede ser equivalente a sí mismo" };
  if (equivalenteAId && !(await prisma.empleado.findUnique({ where: { id: equivalenteAId } }))) return { ok: false, error: "Elegí a quién es equivalente" };
  // FB-376: centro de costo (código; vacío = sin centro)
  const centroCosto = x.centroCosto === undefined ? undefined : x.centroCosto.trim() || null;
  if (centroCosto && !(await prisma.centroCosto.findFirst({ where: { codigo: centroCosto } }))) return { ok: false, error: "Centro de costo inválido" };
  if (x.soloPlus && x.sueldoFijo?.trim()) return { ok: false, error: "Elegí: sueldo fijo o solo Plus (L2)" };
  if (x.soloPlus && x.esChofer) return { ok: false, error: "Un chofer no puede cobrar solo el Plus acá" };
  if (!AREAS_SUELDO[x.area]) return { ok: false, error: "Elegí el área" };
  const sectorId = x.sectorId === undefined ? undefined : /^\d+$/.test(x.sectorId) ? Number(x.sectorId) : null;
  if (sectorId && !(await prisma.sectorSueldo.findUnique({ where: { id: sectorId } }))) return { ok: false, error: "Sector inválido" };
  // FB-362: sueldo fijo (vacío = tiene recibo)
  const fijo = x.sueldoFijo === undefined ? undefined : x.sueldoFijo.trim() ? numero(x.sueldoFijo) : null;
  if (fijo === null && x.sueldoFijo?.trim()) return { ok: false, error: "Sueldo fijo inválido" };
  if (fijo && (d(fijo).lte(0) || d(fijo).decimalPlaces() > 2)) return { ok: false, error: "Sueldo fijo inválido" };
  if (fijo && x.esChofer) return { ok: false, error: "Un chofer no puede tener sueldo fijo acá (se paga con su liquidación)" };
  const convenioPlusId = x.convenioPlusId && /^\d+$/.test(x.convenioPlusId) ? Number(x.convenioPlusId) : null;
  if (convenioPlusId && !(await prisma.convenioPlus.findUnique({ where: { id: convenioPlusId } }))) return { ok: false, error: "Convenio inválido" };
  const gremio = x.gremio === undefined ? undefined : x.gremio.trim().toUpperCase().slice(0, 10) || null;
  const cbu = (x.cbu ?? "").replace(/\D/g, "");
  if (cbu && cbu.length !== 22) return { ok: false, error: "El CBU tiene que tener 22 dígitos" };
  const antes = await prisma.empleado.findUnique({ where: { id } });
  if (!antes) return { ok: false, error: "No existe" };
  await prisma.$transaction(async (tx) => {
    const e = await tx.empleado.update({ where: { id }, data: { area: x.area, esChofer: x.esChofer, ...(x.esVendedor === undefined ? {} : { esVendedor: x.esVendedor }), convenioPlusId, ...(gremio === undefined ? {} : { gremio }), banco: x.banco?.trim().slice(0, 60) || null, cbu: cbu || null, ...(x.observaciones === undefined ? {} : { observaciones: x.observaciones.trim().slice(0, 300) || null }), activo: x.activo, ...(fijo === undefined ? {} : { sueldoFijo: fijo }), ...(x.cobraPlus === undefined ? {} : { cobraPlus: x.cobraPlus }), ...(sectorId === undefined ? {} : { sectorId }), ...(centroCosto === undefined ? {} : { centroCosto }), ...(x.soloPlus === undefined ? {} : { soloPlus: x.soloPlus, ...(x.soloPlus ? { cobraPlus: true } : {}) }), ...(equivalenteAId === undefined ? {} : { equivalenteAId }) } });
    // Si cambia «es chofer», sus meses sin pagos pasan a ser (o dejar de ser) solo banco
    if (antes.esChofer !== x.esChofer) {
      await tx.sueldoEmpleado.updateMany({ where: { empleadoId: id, pagos: { none: { pago: { anulado: false } } } }, data: { soloBanco: x.esChofer } });
      for (const p of await tx.sueldoEmpleado.findMany({ where: { empleadoId: id }, select: { periodoId: true } })) await generarCargasChoferes(tx, p.periodoId);
    }
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: id, antes: { empleado: antes }, despues: { empleado: e } }, tx);
  });
  return { ok: true };
}

/**
 * Costo de sueldos por área de los meses del rango (sin choferes: sus cargas van a los camiones): el costo total del
 * empleador de los recibos (o remunerativo + no remunerativo si se importó el Excel) + Plus.
 */
export async function costoSueldosPorArea(desde: Date, hasta: Date) {
  const p0 = desde.toISOString().slice(0, 7), p1 = hasta.toISOString().slice(0, 7);
  const lineas = await prisma.sueldoEmpleado.findMany({ where: { soloBanco: false, periodoSueldo: { periodo: { gte: p0, lte: p1 } } }, select: { remunerativo: true, noRemunerativo: true, plus: true, costoEmpleador: true, empleado: { select: { area: true } } } });
  const m = new Map<string, Decimal>();
  for (const l of lineas) m.set(l.empleado.area, (m.get(l.empleado.area) ?? new Decimal(0)).add(costoLinea(l)));
  return m;
}

/**
 * Choferes: las contribuciones del empleador de su recibo van como gasto «Leyes sociales» a los camiones que manejó
 * en el mes, repartidas por cantidad de viajes (sin viajes: al camión de su equipo asignado). Se rehacen cada vez
 * (al importar, al cambiar «es chofer» o con el botón del mes). Devuelve avisos de los que no se pudieron cargar.
 */
export async function generarCargasChoferes(tx: Tx, periodoId: number): Promise<string[]> {
  const per = await tx.periodoSueldo.findUniqueOrThrow({ where: { id: periodoId }, include: { lineas: { include: { empleado: true } } } });
  await tx.gastoFlota.deleteMany({ where: { sueldoEmpleadoId: { in: per.lineas.map((l) => l.id) } } });
  const [a, m] = per.periodo.split("-").map(Number);
  const desde = new Date(Date.UTC(a, m - 1, 1)), hasta = new Date(Date.UTC(a, m, 0));
  const categoria = await tx.categoriaGastoFlota.findUnique({ where: { codigo: "LEYES_SOCIALES" } });
  const avisos: string[] = [];
  const conCargas = per.lineas.filter((x) => x.soloBanco && x.contribuciones && d(x.contribuciones).gt(0));
  const choferes = conCargas.length ? await tx.chofer.findMany({ select: { id: true, cuil: true, dni: true, nombre: true, apellido: true } }) : [];
  for (const l of conCargas) {
    const chofer = choferDeEmpleado(choferes, l.empleado);
    if (!chofer) { avisos.push(`${l.empleado.nombre}: no hay un chofer con ese CUIL, DNI o nombre (las cargas no se cargaron a ningún camión)`); continue; }
    const viajes = await tx.viaje.findMany({ where: { choferId: chofer.id, fecha: { gte: desde, lte: hasta }, estado: { not: "CANCELADO" }, tipoTransporte: { not: "CONTRATADO" }, camionId: { not: null } }, select: { camionId: true } });
    const porCamion = new Map<number, number>();
    for (const v of viajes) porCamion.set(v.camionId!, (porCamion.get(v.camionId!) ?? 0) + 1);
    if (!porCamion.size) {
      const u = await tx.unidad.findFirst({ where: { choferId: chofer.id, activo: true }, select: { camionId: true } });
      if (u) porCamion.set(u.camionId, 1);
      else { avisos.push(`${l.empleado.nombre}: sin viajes en el mes ni camión asignado (las cargas no se cargaron a ningún camión)`); continue; }
    }
    const total = d(l.contribuciones), cant = [...porCamion.values()].reduce((s, n) => s + n, 0);
    let resto = total;
    const camiones = [...porCamion.entries()];
    for (const [i, [camionId, n]] of camiones.entries()) {
      const parte = i === camiones.length - 1 ? resto : total.mul(n).div(cant).toDecimalPlaces(2);
      resto = resto.sub(parte);
      await tx.gastoFlota.create({ data: { fecha: hasta, equipoId: camionId, categoria: "LEYES_SOCIALES", categoriaId: categoria?.id ?? null, descripcion: `Cargas sociales ${l.empleado.nombre} (recibo ${etiquetaLiquidacion(per)}${camiones.length > 1 ? `, ${n} de ${cant} viajes` : ""})`.slice(0, 300), importe: parte.toString(), sueldoEmpleadoId: l.id } });
    }
  }
  return avisos;
}

/**
 * FB-389: el chofer (de Choferes) que corresponde a un empleado: por CUIL; si no, por DNI (el del medio del CUIL);
 * si no, por apellido y nombre (sin tildes ni mayúsculas), solo si hay uno solo.
 */
export function choferDeEmpleado<C extends { id: number; cuil: string | null; dni: string; nombre: string; apellido: string }>(choferes: C[], e: { cuil: string; nombre: string }): C | undefined {
  const cuil = e.cuil.replace(/\D/g, "");
  const porCuil = choferes.find((c) => c.cuil && c.cuil.replace(/\D/g, "") === cuil);
  if (porCuil) return porCuil;
  const dni = cuil.length === 11 ? cuil.slice(2, 10).replace(/^0+/, "") : "";
  const porDni = dni ? choferes.filter((c) => c.dni.replace(/\D/g, "").replace(/^0+/, "") === dni) : [];
  if (porDni.length === 1) return porDni[0];
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-ZÑ ]/g, " ").split(/\s+/).filter(Boolean);
  const pal = new Set(norm(e.nombre));
  const porNombre = choferes.filter((c) => { const ap = norm(c.apellido), no = norm(c.nombre); return ap.length > 0 && no.length > 0 && ap.every((w) => pal.has(w)) && pal.has(no[0]); });
  return porNombre.length === 1 ? porNombre[0] : undefined;
}

/** Rehacer las cargas de los choferes de un mes (por ejemplo, después de cargar viajes del mes). */
export async function rehacerCargasChoferes(periodoId: number, usuarioId: number) {
  return prisma.$transaction(async (tx) => {
    const avisos = await generarCargasChoferes(tx, periodoId);
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: periodoId, despues: { cargasChoferes: "rehechas", avisos } }, tx);
    return avisos;
  });
}

/**
 * FB-362: agrega (o actualiza, si todavía no tienen pagos) los sueldos fijos de la empresa al mes: neto = monto fijo de la ficha.
 * Los que vienen en los recibos no se tocan. Devuelve los ids de los empleados con sueldo fijo en el mes.
 */
export async function agregarSueldosFijos(tx: Tx, periodoId: number, enRecibos: number[] = []) {
  const per = await tx.periodoSueldo.findUniqueOrThrow({ where: { id: periodoId } });
  if (per.tipo !== "MENSUAL") return []; // FB-456 / FB-485: el SAC y la final, solo los recibos importados
  // FB-377: también los que cobran solo el Plus (L2), con neto 0; FB-380: y los equivalentes a otro empleado
  const fijos = await tx.empleado.findMany({ where: { razonSocialId: per.razonSocialId, activo: true, esChofer: false, OR: [{ sueldoFijo: { not: null } }, { soloPlus: true }, { equivalenteAId: { not: null } }], id: { notIn: enRecibos } } });
  for (const e of fijos) {
    const eq = e.equivalenteAId ? await netoEquivalente(tx, e.equivalenteAId, per.periodo) : null;
    // FB-380: equivalente que se paga por L2: el monto va al Plus (neto 0)
    const porL2 = eq !== null && e.soloPlus;
    const m = e.soloPlus ? "0" : eq ?? e.sueldoFijo!.toString();
    const montos = { remunerativo: m, noRemunerativo: 0, retenciones: 0, neto: m, contribuciones: null, costoEmpleador: null, sinRecibo: true, soloBanco: false, gremio: e.gremio, categoria: e.categoria, ...(porL2 ? { plus: eq, plusManual: true, plusAnterior: null, porcentajePlus: null } : {}) };
    const l = await tx.sueldoEmpleado.findUnique({ where: { periodoId_empleadoId: { periodoId, empleadoId: e.id } }, include: { pagos: { where: { pago: { anulado: false } } } } });
    if (!l) await tx.sueldoEmpleado.create({ data: { ...montos, periodoId, empleadoId: e.id } });
    else if (l.sinRecibo && !l.pagos.length && !l.netoManual) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: montos });
  }
  return fijos.map((e) => e.id);
}

/** FB-380: el neto del mes del empleado al que es equivalente (de cualquiera de las empresas); 0 si todavía no está. */
async function netoEquivalente(tx: Tx, empleadoId: number, periodo: string) {
  const l = await tx.sueldoEmpleado.findFirst({ where: { empleadoId, periodoSueldo: { periodo, tipo: "MENSUAL" } } });
  return l ? l.neto.toString() : "0";
}

/** FB-380: al importar un mes, los equivalentes (de cualquier empresa) toman el neto de ese mes de su empleado de referencia. */
export async function actualizarEquivalentes(tx: Tx, periodo: string) {
  const lineas = await tx.sueldoEmpleado.findMany({ where: { periodoSueldo: { periodo, tipo: "MENSUAL" }, sinRecibo: true, netoManual: false, empleado: { equivalenteAId: { not: null } }, pagos: { none: { pago: { anulado: false } } } }, include: { empleado: { select: { equivalenteAId: true, soloPlus: true } } } });
  for (const l of lineas) {
    const m = await netoEquivalente(tx, l.empleado.equivalenteAId!, periodo);
    if (l.empleado.soloPlus) { if (!d(m).eq(d(l.plus))) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { plus: m, plusManual: true } }); }
    else if (!d(m).eq(d(l.neto))) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { neto: m, remunerativo: m } });
  }
}

/** FB-380: cambiar a mano el neto de un empleado sin recibo (sueldo fijo o equivalente) en un mes: ya no se pisa solo. */
export async function cargarNetoLinea(lineaId: number, valor: string, usuarioId: number): Promise<R> {
  const v = numero(valor);
  if (v === null || d(v).lt(0) || d(v).decimalPlaces() > 2) return { ok: false, error: "Neto inválido" };
  const l = await prisma.sueldoEmpleado.findUnique({ where: { id: lineaId }, include: { periodoSueldo: true } });
  if (!l) return { ok: false, error: "No existe" };
  if (!l.sinRecibo) return { ok: false, error: "El neto de los que cobran por recibo sale del recibo" };
  const pagado = await pagadoLinea(prisma, lineaId), adel = (await llevaAdelantos(prisma, l)) ? await adelantosLinea(prisma, l.empleadoId, l.periodoSueldo.periodo) : new Decimal(0); // FB-485
  if (d(v).add(plusTotal(l)).sub(adel).lt(pagado)) return { ok: false, error: "Con ese neto lo pagado supera lo que corresponde pagar" };
  await prisma.$transaction(async (tx) => {
    await tx.sueldoEmpleado.update({ where: { id: lineaId }, data: { neto: v, remunerativo: v, netoManual: true } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: l.periodoId, antes: { lineaId, neto: l.neto.toString() }, despues: { lineaId, neto: v, manual: true } }, tx);
  });
  return { ok: true };
}

/** FB-362: botón del mes: agrega los sueldos fijos que falten (o les pone el monto actual si no tienen pagos) y recalcula el Plus. */
export async function actualizarSueldosFijos(periodoId: number, usuarioId: number): Promise<R<{ cantidad: number }>> {
  const tipoPer = (await prisma.periodoSueldo.findUnique({ where: { id: periodoId } }))?.tipo;
  if (tipoPer === "SAC" || tipoPer === "FINAL") return { ok: false, error: `${tipoPer === "SAC" ? "El SAC" : "La liquidación final"} no lleva sueldos fijos: solo los recibos importados` };
  const cantidad = await prisma.$transaction(async (tx) => {
    const enRecibos = (await tx.sueldoEmpleado.findMany({ where: { periodoId, sinRecibo: false }, select: { empleadoId: true } })).map((l) => l.empleadoId);
    const ids = await agregarSueldosFijos(tx, periodoId, enRecibos);
    // Los que dejaron de tener sueldo fijo (o se desactivaron) y no tienen pagos, salen del mes
    await tx.sueldoEmpleado.deleteMany({ where: { periodoId, sinRecibo: true, empleadoId: { notIn: ids }, pagos: { none: {} } } });
    await actualizarEquivalentes(tx, (await tx.periodoSueldo.findUniqueOrThrow({ where: { id: periodoId } })).periodo);
    await calcularPlusLineas(tx, periodoId, false);
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: periodoId, despues: { sueldosFijos: ids.length } }, tx);
    return ids.length;
  });
  return { ok: true, cantidad };
}

/** FB-362: alta a mano de un empleado sin recibo (sueldo fijo). */
export async function crearEmpleadoFijo(x: { razonSocialId: string; nombre: string; cuil: string; legajo?: string; area: string; sueldoFijo: string; cobraPlus: boolean; convenioPlusId?: string; sectorId?: string; cbu?: string; soloPlus?: boolean; centroCosto?: string; equivalenteAId?: string; /** FB-447: con recibo (L1): el sueldo sale del resumen del contador */ conRecibo?: boolean; fechaIngreso?: string; esChofer?: boolean }, usuarioId: number): Promise<R<{ id: number }>> {
  const equiv = x.equivalenteAId && /^\d+$/.test(x.equivalenteAId) ? await prisma.empleado.findUnique({ where: { id: Number(x.equivalenteAId) } }) : null;
  if (x.equivalenteAId && !equiv) return { ok: false, error: "Elegí a quién es equivalente" };
  const rs = await prisma.razonSocial.findFirst({ where: { id: Number(x.razonSocialId), activo: true } });
  if (!rs) return { ok: false, error: "Elegí la empresa" };
  if (!x.nombre.trim()) return { ok: false, error: "Falta el nombre" };
  const cuil = normalizarCuit(x.cuil);
  if (!cuitValido(cuil)) return { ok: false, error: "CUIL inválido" };
  if (!AREAS_SUELDO[x.area]) return { ok: false, error: "Elegí el área" };
  // FB-377: solo Plus (L2): sin sueldo fijo, cobra el Plus
  // FB-447: con recibo (L1): sin sueldo fijo; lo de cada mes viene en el resumen del contador
  const fijo = x.conRecibo || x.soloPlus || equiv ? null : numero(x.sueldoFijo);
  if (!x.conRecibo && !x.soloPlus && !equiv && (!fijo || d(fijo).lte(0) || d(fijo).decimalPlaces() > 2)) return { ok: false, error: "Poné el sueldo fijo mensual" };
  const ingreso = x.fechaIngreso && /^\d{4}-\d{2}-\d{2}$/.test(x.fechaIngreso) ? new Date(`${x.fechaIngreso}T00:00:00Z`) : null;
  const centro = x.centroCosto?.trim() || null;
  if (centro && !(await prisma.centroCosto.findFirst({ where: { codigo: centro } }))) return { ok: false, error: "Centro de costo inválido" };
  const cbu = (x.cbu ?? "").replace(/\D/g, "");
  if (cbu && cbu.length !== 22) return { ok: false, error: "El CBU tiene que tener 22 dígitos" };
  if (await prisma.empleado.findUnique({ where: { razonSocialId_cuil: { razonSocialId: rs.id, cuil } } })) return { ok: false, error: `Ya hay un empleado con ese CUIL en ${rs.nombre}: buscalo en la lista y cambiá lo que haga falta en su ficha` };
  const convenioPlusId = x.convenioPlusId && /^\d+$/.test(x.convenioPlusId) ? Number(x.convenioPlusId) : null;
  const sector = x.sectorId && /^\d+$/.test(x.sectorId) ? await prisma.sectorSueldo.findUnique({ where: { id: Number(x.sectorId) } }) : null;
  const e = await prisma.$transaction(async (tx) => {
    const e = await tx.empleado.create({ data: { razonSocialId: rs.id, nombre: x.nombre.trim().toUpperCase().slice(0, 120), cuil, legajo: x.legajo?.trim() || null, area: sector?.area ?? x.area, sectorId: sector?.id ?? null, sueldoFijo: fijo, soloPlus: !!x.soloPlus, equivalenteAId: x.conRecibo ? null : equiv?.id ?? null, centroCosto: centro, cobraPlus: x.soloPlus ? true : x.cobraPlus, fechaIngreso: ingreso, esChofer: !!x.esChofer, convenioPlusId: x.cobraPlus || x.soloPlus ? convenioPlusId : null, cbu: cbu || null } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "sueldos", registroId: e.id, despues: { empleado: e } }, tx);
    return e;
  });
  return { ok: true, id: e.id };
}

/** FB-364: alta / edición de un sector: con qué convenio se actualiza el Plus de los suyos y su área para el costo. */
export async function guardarSector(x: { id?: number; nombre: string; convenioPlusId?: string; area: string; activo?: boolean }, usuarioId: number): Promise<R> {
  const nombre = x.nombre.trim().slice(0, 60);
  if (!nombre) return { ok: false, error: "Poné el nombre del sector" };
  if (!AREAS_SUELDO[x.area]) return { ok: false, error: "Elegí el área para el costo" };
  const convenioPlusId = x.convenioPlusId && /^\d+$/.test(x.convenioPlusId) ? Number(x.convenioPlusId) : null;
  const otro = await prisma.sectorSueldo.findFirst({ where: { nombre: { equals: nombre, mode: "insensitive" }, ...(x.id ? { NOT: { id: x.id } } : {}) } });
  if (otro) return { ok: false, error: "Ya existe un sector con ese nombre" };
  await prisma.$transaction(async (tx) => {
    const sec = x.id
      ? await tx.sectorSueldo.update({ where: { id: x.id }, data: { nombre, convenioPlusId, area: x.area, ...(x.activo === undefined ? {} : { activo: x.activo }) } })
      : await tx.sectorSueldo.create({ data: { nombre, convenioPlusId, area: x.area } });
    // Los empleados del sector toman su área para el costo
    await tx.empleado.updateMany({ where: { sectorId: sec.id }, data: { area: sec.area } });
    await auditar({ usuarioId, operacion: x.id ? "EDITAR" : "CREAR", modulo: "sueldos", registroId: sec.id, despues: { sectorSueldo: sec } }, tx);
  });
  return { ok: true };
}

/** FB-364: asignar el sector a varios empleados (toman su área). Con «quitarPropio», además se les borra el convenio propio. */
export async function asignarSector(empleadoIds: number[], sectorId: number | null, quitarPropio: boolean, usuarioId: number): Promise<R> {
  if (!empleadoIds.length) return { ok: false, error: "Elegí los empleados" };
  const sec = sectorId ? await prisma.sectorSueldo.findFirst({ where: { id: sectorId, activo: true } }) : null;
  if (sectorId && !sec) return { ok: false, error: "Sector inválido" };
  await prisma.$transaction(async (tx) => {
    await tx.empleado.updateMany({ where: { id: { in: empleadoIds } }, data: { sectorId, ...(sec ? { area: sec.area } : {}), ...(quitarPropio ? { convenioPlusId: null } : {}) } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: null, despues: { asignarSector: sectorId, quitarPropio, empleados: empleadoIds } }, tx);
  });
  return { ok: true };
}

/** FB-375: ajuste del Plus de un empleado en el mes (se suma a lo que cobra de Plus; puede ser negativo, no más que el Plus). */
export async function cargarAjustePlus(lineaId: number, valor: string, usuarioId: number): Promise<R> {
  const v = valor.trim() ? numero(valor) : "0";
  if (v === null || d(v).decimalPlaces() > 2) return { ok: false, error: "Ajuste inválido" };
  const l = await prisma.sueldoEmpleado.findUnique({ where: { id: lineaId }, include: { empleado: { select: { cobraPlus: true } }, periodoSueldo: true } });
  if (!l) return { ok: false, error: "No existe" };
  if (l.soloBanco || !l.empleado.cobraPlus) return { ok: false, error: "Este empleado no cobra Plus" };
  if (l.periodoSueldo.tipo === "SAC") return { ok: false, error: "El SAC no lleva Plus" };
  if (l.periodoSueldo.tipo === "FINAL") return { ok: false, error: "En la liquidación final el Plus se carga a mano (sin ajuste)" };
  if (d(l.plus).add(v).lt(0)) return { ok: false, error: "El ajuste no puede dejar el Plus en negativo" };
  const pagado = await pagadoLinea(prisma, lineaId), adel = (await llevaAdelantos(prisma, l)) ? await adelantosLinea(prisma, l.empleadoId, l.periodoSueldo.periodo) : new Decimal(0); // FB-485
  if (d(l.neto).add(l.plus.toString()).add(v).sub(adel).lt(pagado)) return { ok: false, error: "Con ese ajuste lo pagado supera lo que corresponde pagar" };
  await prisma.$transaction(async (tx) => {
    await tx.sueldoEmpleado.update({ where: { id: lineaId }, data: { ajustePlus: v } });
    // El mes siguiente (si ya está importado) parte de Plus + ajuste
    const sig = await tx.periodoSueldo.findUnique({ where: { razonSocialId_periodo_tipo: { razonSocialId: l.periodoSueldo.razonSocialId, periodo: periodoSiguiente(l.periodoSueldo.periodo), tipo: "MENSUAL" } } });
    if (sig) await calcularPlusLineas(tx, sig.id, false);
    await recalcularSacDelMes(tx, l.periodoSueldo.razonSocialId, l.periodoSueldo.periodo); // FB-478
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: l.periodoId, antes: { lineaId, ajustePlus: l.ajustePlus.toString() }, despues: { lineaId, ajustePlus: v } }, tx);
  });
  return { ok: true };
}

const periodoSiguiente = (p: string) => { const [a, m] = p.split("-").map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`; };

/** FB-376: asignar el centro de costo a varios empleados (vacío = sacarlo). */
export async function asignarCentroCosto(empleadoIds: number[], centro: string | null, usuarioId: number): Promise<R> {
  if (!empleadoIds.length) return { ok: false, error: "Elegí los empleados" };
  if (centro && !(await prisma.centroCosto.findFirst({ where: { codigo: centro, activo: true } }))) return { ok: false, error: "Centro de costo inválido" };
  await prisma.$transaction(async (tx) => {
    await tx.empleado.updateMany({ where: { id: { in: empleadoIds } }, data: { centroCosto: centro } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: null, despues: { asignarCentroCosto: centro, empleados: empleadoIds } }, tx);
  });
  return { ok: true };
}

/**
 * FB-477: borrar un mes de sueldos (por ejemplo, para volver a importarlo). No se puede si tiene pagos hechos (hay que
 * anularlos primero) ni si las cargas sociales de los choferes ya se pagaron desde una caja. Se borran sus renglones,
 * las cargas sociales que generó en los camiones y el detalle de los pagos anulados; los adelantos quedan (son del
 * empleado y se vuelven a descontar si se importa de nuevo el mes). Queda en la auditoría.
 */
export async function borrarPeriodoSueldo(id: number, usuarioId: number): Promise<R<{ etiqueta: string }>> {
  const per = await prisma.periodoSueldo.findUnique({ where: { id }, include: { razonSocial: { select: { nombre: true } }, lineas: { select: { id: true, neto: true, empleadoId: true, empleado: { select: { nombre: true } }, pagos: { select: { id: true, importe: true, pago: { select: { id: true, anulado: true, fecha: true } } } } } } } });
  if (!per) return { ok: false, error: "Ese mes no existe" };
  const etiqueta = etiquetaLiquidacion(per);
  const activos = per.lineas.flatMap((l) => l.pagos).filter((p) => !p.pago.anulado);
  if (activos.length) {
    const pagos = [...new Set(activos.map((p) => p.pago.id))].length;
    return { ok: false, error: `${etiqueta} tiene ${pagos} pago${pagos === 1 ? "" : "s"} registrado${pagos === 1 ? "" : "s"}: anulalo${pagos === 1 ? "" : "s"} primero (en la ficha del mes) y después borrá el mes` };
  }
  const lineas = per.lineas.map((l) => l.id);
  const gastos = await prisma.gastoFlota.findMany({ where: { sueldoEmpleadoId: { in: lineas } }, select: { id: true, movimientoTesoreria: { select: { id: true, anulado: true } } } });
  if (gastos.some((g) => g.movimientoTesoreria && !g.movimientoTesoreria.anulado)) return { ok: false, error: `Las cargas sociales de los choferes de ${etiqueta} ya se pagaron desde una caja: anulá ese pago en Gastos de flota y después borrá el mes` };
  await prisma.$transaction(async (tx) => {
    await tx.pagoSueldoItem.deleteMany({ where: { sueldoEmpleadoId: { in: lineas } } });
    await tx.gastoFlota.deleteMany({ where: { id: { in: gastos.map((g) => g.id) } } });
    await tx.sueldoEmpleado.deleteMany({ where: { periodoId: id } });
    await tx.periodoSueldo.delete({ where: { id } });
    // FB-485: borrar la liquidación final vuelve a dar de alta a sus empleados
    if (per.tipo === "FINAL") await tx.empleado.updateMany({ where: { id: { in: per.lineas.map((l) => l.empleadoId) }, activo: false }, data: { activo: true } });
    await auditar({ usuarioId, operacion: "BORRAR", modulo: "sueldos", registroId: id, antes: { mes: etiqueta, empresa: per.razonSocial.nombre, empleados: per.lineas.length, neto: per.lineas.reduce((a, l) => a.add(l.neto.toString()), new Decimal(0)).toString(), cargasSocialesChoferes: gastos.length, pagosAnulados: [...new Set(per.lineas.flatMap((l) => l.pagos.map((p) => p.pago.id)))] } }, tx);
  });
  return { ok: true, etiqueta };
}
