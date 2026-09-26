// Caja y bancos: saldos por cuenta, movimientos (los de cobranzas y pagos se generan solos),
// transferencias entre cuentas y gastos/ingresos directos. Nada se borra: se anula.
import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { CATEGORIAS_GASTO_TESORERIA, CATEGORIAS_INGRESO_TESORERIA } from "./calculos";
import { existeCentroCosto } from "../costos/centros";
import { LOCK_TESORERIA, bloquear, d, fechaDe, numero, type Errores, type Resultado } from "./comun";

/** Saldo de cada cuenta = saldo inicial + movimientos no anulados. */
export async function saldosCuentas(incluirInactivas = false) {
  const [cuentas, sumas] = await Promise.all([
    prisma.cuentaTesoreria.findMany({ where: incluirInactivas ? {} : { activo: true }, orderBy: [{ tipo: "asc" }, { nombre: "asc" }] }),
    prisma.movimientoTesoreria.groupBy({ by: ["cuentaId"], where: { anulado: false }, _sum: { importe: true } }),
  ]);
  return cuentas.map((c) => ({ cuenta: c, saldo: d(c.saldoInicial).add(d(sumas.find((s) => s.cuentaId === c.id)?._sum.importe ?? 0)) }));
}

/** Movimientos de una cuenta en un período con saldo anterior y saldo acumulado. */
export async function movimientosCuenta(cuentaId: number, desde: Date | null, hasta: Date | null) {
  const cuenta = await prisma.cuentaTesoreria.findUniqueOrThrow({ where: { id: cuentaId } });
  const antes = desde ? await prisma.movimientoTesoreria.aggregate({ where: { cuentaId, anulado: false, fecha: { lt: desde } }, _sum: { importe: true } }) : null;
  const movs = await prisma.movimientoTesoreria.findMany({
    where: { cuentaId, ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}) },
    include: { cobranza: { select: { id: true, numero: true } }, pago: { select: { id: true, numero: true } } },
    orderBy: [{ fecha: "asc" }, { id: "asc" }],
  });
  const anterior = d(cuenta.saldoInicial).add(d(antes?._sum.importe ?? 0));
  let saldo = anterior, ingresos = new Decimal(0), egresos = new Decimal(0);
  const filas = movs.map((m) => {
    if (!m.anulado) {
      saldo = saldo.add(d(m.importe));
      if (d(m.importe).gt(0)) ingresos = ingresos.add(d(m.importe)); else egresos = egresos.add(d(m.importe).neg());
    }
    return { m, saldo };
  });
  return { cuenta, anterior, ingresos, egresos, actual: saldo, filas };
}

export async function transferirEntreCuentas(e: { fecha: string; desdeId: string; haciaId: string; importe: string; descripcion: string }, usuarioId: number, esDemo = false): Promise<Resultado<{ id: string }>> {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  const desde = Number(e.desdeId), hacia = Number(e.haciaId);
  if (!desde || !hacia || desde === hacia) errores.cuentas = "Elegí dos cuentas distintas";
  const imp = numero(e.importe);
  if (!imp || d(imp).lte(0) || d(imp).decimalPlaces() > 2) errores.importe = "Importe inválido";
  if (Object.keys(errores).length) return { ok: false, errores };
  const cuentas = await prisma.cuentaTesoreria.findMany({ where: { id: { in: [desde, hacia] }, activo: true } });
  if (cuentas.length !== 2) return { ok: false, errores: { cuentas: "Cuenta inválida o inactiva" } };
  const nombre = (id: number) => cuentas.find((c) => c.id === id)!.nombre;
  const transferenciaId = randomUUID();
  const detalle = e.descripcion.trim();
  await prisma.$transaction(async (tx) => {
    await bloquear(tx, LOCK_TESORERIA);
    await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: desde, tipo: "TRANSFERENCIA", importe: d(imp).neg().toString(), descripcion: `Transferencia a ${nombre(hacia)}${detalle ? ` · ${detalle}` : ""}`, transferenciaId, usuarioId, esDemo } });
    await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: hacia, tipo: "TRANSFERENCIA", importe: imp!, descripcion: `Transferencia desde ${nombre(desde)}${detalle ? ` · ${detalle}` : ""}`, transferenciaId, usuarioId, esDemo } });
    await auditar({ usuarioId, operacion: "TRANSFERENCIA", modulo: "tesoreria", registroId: transferenciaId, despues: { desde: nombre(desde), hacia: nombre(hacia), importe: imp } }, tx);
  });
  return { ok: true, id: transferenciaId };
}

/** Gasto o ingreso directo de caja/banco (comisiones bancarias, impuestos, aportes…), con categoría. */
export async function registrarMovimientoDirecto(e: { fecha: string; cuentaId: string; tipo: string; categoria: string; importe: string; descripcion: string; referencia?: string; centroCosto?: string }, usuarioId: number, esDemo = false): Promise<Resultado> {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  if (e.tipo !== "GASTO" && e.tipo !== "INGRESO") errores.tipo = "Tipo inválido";
  const cats = e.tipo === "GASTO" ? CATEGORIAS_GASTO_TESORERIA : CATEGORIAS_INGRESO_TESORERIA;
  if (!cats.some((c) => c.valor === e.categoria)) errores.categoria = "Elegí la categoría";
  const imp = numero(e.importe);
  if (!imp || d(imp).lte(0) || d(imp).decimalPlaces() > 2) errores.importe = "Importe inválido";
  if (!e.descripcion.trim()) errores.descripcion = "Indicá el detalle";
  const cuenta = Number(e.cuentaId) ? await prisma.cuentaTesoreria.findFirst({ where: { id: Number(e.cuentaId), activo: true } }) : null;
  if (!cuenta) errores.cuentaId = "Elegí la caja o banco";
  const centroCosto = e.centroCosto?.trim() || null;
  if (centroCosto && !(await existeCentroCosto(centroCosto))) errores.centroCosto = "Centro de costo inválido";
  if (Object.keys(errores).length) return { ok: false, errores };
  const m = await prisma.$transaction(async (tx) => {
    const m = await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: cuenta!.id, tipo: e.tipo, categoria: e.categoria, centroCosto, importe: e.tipo === "GASTO" ? d(imp).neg().toString() : imp!, descripcion: e.descripcion.trim(), referencia: e.referencia?.trim() || null, usuarioId, esDemo } });
    await auditar({ usuarioId, operacion: e.tipo, modulo: "tesoreria", registroId: m.id, despues: { cuenta: cuenta!.nombre, categoria: e.categoria, importe: imp, descripcion: e.descripcion.trim() } }, tx);
    return m;
  });
  return { ok: true, id: m.id };
}

/** Anula un gasto/ingreso directo o una transferencia (las dos patas). Los de cobranzas y pagos se anulan desde su comprobante. */
export async function anularMovimiento(id: number, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Indicá el motivo" };
  const m = await prisma.movimientoTesoreria.findUnique({ where: { id } });
  if (!m) return { ok: false, error: "No existe" };
  if (m.anulado) return { ok: false, error: "Ya está anulado" };
  if (m.cobranzaId || m.pagoId || m.liquidacionId) return { ok: false, error: "Este movimiento se anula desde su cobranza, pago o liquidación" };
  await prisma.$transaction(async (tx) => {
    await tx.movimientoTesoreria.updateMany({ where: m.transferenciaId ? { transferenciaId: m.transferenciaId } : { id }, data: { anulado: true, motivoAnulacion: motivo.trim() } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "tesoreria", registroId: id, despues: { motivo: motivo.trim(), transferencia: m.transferenciaId } }, tx);
  });
  return { ok: true };
}
