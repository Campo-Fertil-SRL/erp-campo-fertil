// Caja y bancos: saldos por cuenta, movimientos (los de cobranzas y pagos se generan solos),
// transferencias entre cuentas y gastos/ingresos directos. Nada se borra: se anula.
import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { CATEGORIAS_GASTO_TESORERIA, CATEGORIAS_INGRESO_TESORERIA } from "./calculos";
import { whereCuentas, type ConCuentas } from "./accesoCuentas";
import { existeCentroCosto } from "../costos/centros";
import { LOCK_TESORERIA, bloquear, d, fechaDe, numero, type Errores, type Resultado } from "./comun";
import { siguienteNumero } from "../talonarios";
import { viajePorCtg } from "../viajes/porCtg";

/** Saldo de cada cuenta = saldo inicial + movimientos no anulados. */
export async function saldosCuentas(incluirInactivas = false, u?: ConCuentas) {
  const [cuentas, sumas] = await Promise.all([
    prisma.cuentaTesoreria.findMany({ where: { ...(incluirInactivas ? {} : { activo: true }), ...whereCuentas(u) }, /* FB-319 */ orderBy: [{ tipo: "asc" }, { nombre: "asc" }] }),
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
    include: { cobranza: { select: { id: true, numero: true } }, pago: { select: { id: true, numero: true } }, gastoFlota: { select: { viajeId: true } } },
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
  if (m.pagoSueldoId || m.adelantoSueldoId) return { ok: false, error: "Este movimiento se anula desde Sueldos (el pago o el adelanto)" }; // FB-350
  // FB-282: un egreso de caja imputado se anula junto con su adelanto o su gasto de equipo
  if (m.adelantoId && !m.adelantoAsociado) {
    const a = await prisma.adelantoChofer.findUnique({ where: { id: m.adelantoId } });
    if (a?.liquidacionId) return { ok: false, error: "El adelanto ya está incluido en una liquidación del chofer: quitalo de esa liquidación primero" };
    if (a?.pagoId) return { ok: false, error: "El adelanto ya se descontó en una orden de pago: anulá esa orden de pago primero" };
  }
  await prisma.$transaction(async (tx) => {
    // FB-283: si el adelanto se había asociado después, anular el movimiento solo lo desasocia de la caja
    if (m.adelantoId && m.adelantoAsociado) await tx.movimientoTesoreria.update({ where: { id }, data: { adelantoId: null } });
    else if (m.adelantoId) await tx.adelantoChofer.update({ where: { id: m.adelantoId }, data: { anulado: true, motivoAnulacion: `Anulado desde la caja: ${motivo.trim()}`.slice(0, 300) } });
    if (m.gastoFlotaId) await tx.gastoFlota.update({ where: { id: m.gastoFlotaId }, data: { activo: false } });
    await tx.movimientoTesoreria.updateMany({ where: m.transferenciaId ? { transferenciaId: m.transferenciaId } : { id }, data: { anulado: true, motivoAnulacion: motivo.trim() } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "tesoreria", registroId: id, despues: { motivo: motivo.trim(), transferencia: m.transferenciaId } }, tx);
  });
  return { ok: true };
}

/**
 * FB-282: egreso de una caja imputado en el momento: un ADELANTO a un chofer (queda en su cuenta corriente para descontar
 * en la orden de pago) o un GASTO de un equipo (va al resultado de ese camión / equipo; no toca la cuenta del chofer).
 * FB-288: en el gasto se elige el tipo (Peaje / Playa / Otro…). Si es PLAYA, el CTG busca el viaje: el gasto queda en el
 * camión de ese viaje y vinculado al viaje. Si no, se indica el equipo (dominio) y, opcional, el chofer (solo como dato).
 * El movimiento de la caja y el adelanto / gasto se crean juntos y se anulan juntos.
 */
export async function egresoCajaImputado(e: {
  fecha: string; cuentaId: string; destino: string; importe: string; descripcion: string;
  choferId?: string; equipoId?: string; categoriaGastoId?: string; viajeId?: string; proveedorId?: string; numeroFactura?: string; referencia?: string;
  /** FB-288: código del tipo de gasto (PEAJE, PLAYA, OTRO…) y CTG del viaje (para PLAYA) */ tipoGasto?: string; ctg?: string;
}, usuarioId: number, esDemo = false): Promise<Resultado> {
  const errores: Errores = {};
  const fecha = fechaDe(e.fecha);
  if (!fecha) errores.fecha = "Fecha inválida";
  if (e.destino !== "ADELANTO" && e.destino !== "GASTO_EQUIPO") errores.destino = "Elegí a qué se imputa";
  const imp = numero(e.importe);
  if (!imp || d(imp).lte(0) || d(imp).decimalPlaces() > 2) errores.importe = "Importe inválido";
  if (!e.descripcion.trim()) errores.descripcion = "Indicá el detalle";
  const cuenta = Number(e.cuentaId) ? await prisma.cuentaTesoreria.findFirst({ where: { id: Number(e.cuentaId), activo: true } }) : null;
  if (!cuenta) errores.cuentaId = "Elegí la caja";
  const gasto = e.destino === "GASTO_EQUIPO";
  const chofer = Number(e.choferId) ? await prisma.chofer.findFirst({ where: { id: Number(e.choferId) } }) : null;
  if (e.destino === "ADELANTO" && !chofer) errores.choferId = "Elegí el chofer";
  const categoria = !gasto ? null
    : Number(e.categoriaGastoId) ? await prisma.categoriaGastoFlota.findFirst({ where: { id: Number(e.categoriaGastoId), activo: true } })
    : e.tipoGasto ? await prisma.categoriaGastoFlota.findFirst({ where: { codigo: e.tipoGasto, activo: true } }) : null;
  if (gasto && !categoria) errores.tipoGasto = "Elegí el tipo de gasto";
  // Playa: el viaje sale del CTG (y el equipo es el camión de ese viaje)
  const viaje = gasto && categoria?.codigo === "PLAYA" ? await viajePorCtg(e.ctg ?? "") : null;
  if (gasto && categoria?.codigo === "PLAYA" && !viaje) errores.ctg = e.ctg?.trim() ? `No hay un viaje con el CTG ${e.ctg.trim()}` : "Escribí el CTG del viaje";
  if (viaje && !viaje.camionId) errores.ctg = `El viaje ${viaje.numero} no tiene camión cargado`;
  const equipoId = viaje?.camionId ?? (Number(e.equipoId) || null);
  const equipo = gasto && equipoId ? await prisma.equipo.findFirst({ where: { id: equipoId } }) : null;
  if (gasto && !viaje && !equipo) errores.equipoId = "Elegí el dominio (equipo)";
  if (Object.keys(errores).length) return { ok: false, errores };
  const desc = e.descripcion.trim().slice(0, 200);
  const m = await prisma.$transaction(async (tx) => {
    let adelantoId: number | null = null, gastoFlotaId: number | null = null, detalle = desc;
    if (!gasto && chofer) {
      const a = await tx.adelantoChofer.create({ data: { numero: await siguienteNumero(tx, "ADELANTO"), choferId: chofer.id, fecha: fecha!, importe: imp!, concepto: desc, medio: cuenta!.tipo === "CAJA" ? "EFECTIVO" : "TRANSFERENCIA", usuarioId, esDemo } });
      adelantoId = a.id; detalle = `Adelanto a ${chofer.apellido}, ${chofer.nombre}: ${desc}`;
      await auditar({ usuarioId, operacion: "CREAR", modulo: "adelantos", registroId: a.id, despues: { ...a, desdeCaja: cuenta!.nombre } }, tx);
    } else if (equipo && categoria) {
      // El chofer es solo un dato del gasto: no va a su cuenta corriente
      const quien = viaje?.chofer ?? (chofer ? `${chofer.apellido}, ${chofer.nombre}` : null);
      const descGasto = [desc, viaje ? `viaje ${viaje.numero}` : null, quien ? `chofer ${quien}` : null].filter(Boolean).join(" · ").slice(0, 300);
      const g = await tx.gastoFlota.create({ data: { fecha: fecha!, equipoId: equipo.id, categoria: categoria.codigo, categoriaId: categoria.id, descripcion: descGasto, importe: imp!, viajeId: viaje?.id ?? (Number(e.viajeId) || null), proveedorId: Number(e.proveedorId) || null, numeroFactura: e.numeroFactura?.trim() || null, esDemo } });
      gastoFlotaId = g.id; detalle = `${categoria.nombre} · ${[equipo.patente ?? equipo.interno, viaje?.acoplado].filter(Boolean).join(" + ")}: ${descGasto}`;
      await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos_flota", registroId: g.id, despues: { ...g, desdeCaja: cuenta!.nombre } }, tx);
    }
    const mov = await tx.movimientoTesoreria.create({ data: { fecha: fecha!, cuentaId: cuenta!.id, tipo: e.destino, importe: d(imp).neg().toString(), descripcion: detalle.slice(0, 250), referencia: e.referencia?.trim() || null, adelantoId, gastoFlotaId, usuarioId, esDemo } });
    await auditar({ usuarioId, operacion: e.destino, modulo: "tesoreria", registroId: mov.id, despues: { cuenta: cuenta!.nombre, importe: imp, descripcion: detalle } }, tx);
    return mov;
  });
  return { ok: true, id: m.id };
}

/** FB-283: adelantos ya cargados (no anulados) que todavía no salieron de ninguna caja, desde una fecha. */
export async function adelantosSinCaja(desde: Date) {
  return prisma.adelantoChofer.findMany({
    where: { anulado: false, movimientoTesoreria: null, fecha: { gte: desde } },
    include: { chofer: { select: { apellido: true, nombre: true } } },
    orderBy: [{ fecha: "asc" }, { id: "asc" }],
  });
}

/**
 * FB-283: asocia a una caja adelantos que ya estaban cargados (por ejemplo, de la semana anterior a empezar a llevar la
 * caja). Cada uno genera un egreso en la caja con la fecha y el importe del adelanto; el adelanto no cambia. Solo con
 * tesoreria.configurar (Administrador). Si alguno ya está en una caja o anulado, no se asocia ninguno.
 */
export async function asociarAdelantosCaja(cuentaId: number, ids: number[], usuarioId: number): Promise<{ ok: true; cantidad: number; total: string } | { ok: false; error: string }> {
  const unicos = [...new Set(ids.filter((x) => Number.isInteger(x) && x > 0))];
  if (!unicos.length) return { ok: false, error: "Marcá al menos un adelanto" };
  return prisma.$transaction(async (tx) => {
    await bloquear(tx, LOCK_TESORERIA);
    const cuenta = await tx.cuentaTesoreria.findFirst({ where: { id: cuentaId, activo: true } });
    if (!cuenta) return { ok: false as const, error: "La cuenta no existe o está inactiva" };
    const ade = await tx.adelantoChofer.findMany({ where: { id: { in: unicos } }, include: { chofer: true, movimientoTesoreria: true } });
    if (ade.length !== unicos.length) return { ok: false as const, error: "Algún adelanto ya no existe" };
    const malo = ade.find((a) => a.anulado || a.movimientoTesoreria);
    if (malo) return { ok: false as const, error: `El adelanto N° ${malo.numero ?? malo.id} ${malo.anulado ? "está anulado" : "ya está en una caja"}` };
    let total = new Decimal(0);
    for (const a of ade.sort((x, y) => x.fecha.getTime() - y.fecha.getTime() || x.id - y.id)) {
      const mov = await tx.movimientoTesoreria.create({ data: {
        fecha: a.fecha, cuentaId, tipo: "ADELANTO", importe: d(a.importe).neg().toString(),
        descripcion: `Adelanto N° ${a.numero ?? a.id} a ${a.chofer.apellido}, ${a.chofer.nombre}: ${a.concepto}`.slice(0, 250),
        adelantoId: a.id, adelantoAsociado: true, usuarioId, esDemo: a.esDemo,
      } });
      total = total.add(d(a.importe));
      await auditar({ usuarioId, operacion: "ASOCIAR_ADELANTO", modulo: "tesoreria", registroId: mov.id, despues: { cuenta: cuenta.nombre, adelanto: a.numero ?? a.id, importe: a.importe.toString() } }, tx);
    }
    return { ok: true as const, cantidad: ade.length, total: total.toString() };
  });
}
