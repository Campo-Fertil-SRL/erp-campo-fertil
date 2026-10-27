import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, type EntradaViaje } from "@/lib/viajes/servicio";
import { crearLiquidacion, cambiarEstadoLiquidacion, crearAdelanto, anularAdelanto } from "@/lib/liquidaciones";
import { extractoChofer, pendientesDePago, pendienteDeLiquidar, crearAjuste, anularAjuste, crearPagoChofer, anularPagoChofer } from "@/lib/choferes/cuentaCorriente";
import { fijarProximo, listarTalonarios, numeroComprobante } from "@/lib/talonarios";
import { pdfPagoChofer } from "@/lib/choferes/pdf";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("cuenta corriente de choferes y talonarios (FB-030)", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  const viaje = (o: Partial<EntradaViaje> = {}): EntradaViaje => ({
    fecha: "2026-09-10", clienteId: String(ctx.cli), origenId: String(ctx.o), destinoId: String(ctx.dd), toneladas: "30", toneladasDestino: "30", unidadId: String(ctx.uni), choferId: String(ctx.ch),
    tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "1000000", tarifaChoferModalidad: "POR_VIAJE", tarifaChoferValor: "1000000", ...o,
  });
  const liquidacionAprobada = async (desde = "2026-09-01", hasta = "2026-09-30") => {
    const id = await crearLiquidacion({ choferId: ctx.ch, desde: d(desde), hasta: d(hasta) }, actor);
    await cambiarEstadoLiquidacion(id, "REVISADA", actor);
    await cambiarEstadoLiquidacion(id, "APROBADA", actor);
    return id;
  };

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    Object.assign(ctx, {
      cli: (await prisma.cliente.create({ data: { razonSocial: "Acopio" } })).id,
      o: (await prisma.lugar.create({ data: { nombre: "A" } })).id,
      dd: (await prisma.lugar.create({ data: { nombre: "B" } })).id,
      cam: (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } })).id,
      ch: (await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "10" } })).id,
      banco: (await prisma.cuentaTesoreria.create({ data: { nombre: "Banco", tipo: "BANCO" } })).id,
    });
    ctx.uni = (await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: ctx.cam } })).id;
    for (const f of ["2026-09-10", "2026-09-12"]) { const r = await guardarViaje(viaje({ fecha: f }), null, actor); if (!r.ok) throw new Error(JSON.stringify(r.errores)); }
  });

  it("liquidación sin adelantos; adelantos y ajustes en la cuenta corriente; orden de pago eligiendo qué pagar; anulación", async () => {
    // El adelanto va a la cuenta corriente, no a la liquidación
    const adel = await crearAdelanto({ choferId: ctx.ch, fecha: d("2026-09-15"), importe: "50000", concepto: "Anticipo" }, actor);
    const liq = await liquidacionAprobada();
    const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq }, include: { items: true } });
    expect([l.comision.toString(), l.adelantos.toString(), l.total.toString(), l.items.some((i) => i.tipo === "ADELANTO")]).toEqual(["200000", "0", "200000", false]);
    const aFavor = await crearAjuste({ choferId: ctx.ch, fecha: d("2026-09-20"), tipo: "A_FAVOR", concepto: "Premio", importe: "20000" }, actor);
    const enContra = await crearAjuste({ choferId: ctx.ch, fecha: d("2026-09-21"), tipo: "EN_CONTRA", concepto: "Faltante de carga", importe: "5000" }, actor);
    await expect(crearAjuste({ choferId: ctx.ch, fecha: d("2026-09-21"), tipo: "A_FAVOR", concepto: "", importe: "5" }, actor)).rejects.toThrow(/concepto/);

    let cc = await extractoChofer(ctx.ch);
    expect(cc.saldo.toString()).toBe("165000"); // 200.000 − 50.000 + 20.000 − 5.000
    expect(cc.movimientos.map((m) => [m.tipo, m.comprobante])).toEqual([["ADELANTO", "A-00001"], ["AJUSTE_FAVOR", "AJ-00001"], ["AJUSTE_CONTRA", "AJ-00002"], ["LIQUIDACION", `L-${String(l.numero).padStart(5, "0")}`]]);

    // No se puede pagar dejando saldo en contra; se paga lo elegido (sin el ajuste en contra)
    await expect(crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-01"), medio: "Transferencia", liquidacionIds: [], ajusteIds: [enContra], adelantoIds: [adel] }, actor)).rejects.toThrow(/en contra/);
    const pago = await crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-01"), medio: "Transferencia", cuentaId: ctx.banco, liquidacionIds: [liq], ajusteIds: [aFavor], adelantoIds: [adel] }, actor);
    const p = await prisma.pagoChofer.findUniqueOrThrow({ where: { id: pago }, include: { items: true } });
    expect([p.numero, p.total.toString(), p.items.length]).toEqual([1, "170000", 3]);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq } })).estado).toBe("PAGADA");
    const mov = await prisma.movimientoTesoreria.findFirstOrThrow({ where: { pagoChoferId: pago } });
    expect([mov.tipo, mov.importe.toString()]).toEqual(["PAGO_CHOFER", "-170000"]);
    cc = await extractoChofer(ctx.ch);
    expect(cc.saldo.toString()).toBe("-5000"); // queda el ajuste en contra, pendiente
    const pend = await pendientesDePago(ctx.ch);
    expect([pend.liquidaciones.length, pend.ajustes.map((x) => x.id), pend.adelantos.length]).toEqual([0, [enContra], 0]);
    // Lo pagado no se vuelve a pagar ni se anula suelto
    await expect(crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-02"), medio: "Efectivo", liquidacionIds: [liq], ajusteIds: [], adelantoIds: [] }, actor)).rejects.toThrow(/ya no está pendiente/);
    await expect(anularAjuste(aFavor, "x", actor)).rejects.toThrow(/orden de pago/);
    await expect(anularAdelanto(adel, actor, "x")).rejects.toThrow(/orden de pago/);
    // PDF de la orden de pago
    expect((await pdfPagoChofer(pago)).subarray(0, 4).toString()).toBe("%PDF");

    // Anular la orden de pago: todo vuelve a pendiente y el movimiento del banco se anula
    await expect(anularPagoChofer(pago, "", actor)).rejects.toThrow(/motivo/);
    await anularPagoChofer(pago, "Transferencia rechazada", actor);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq } })).estado).toBe("APROBADA");
    expect((await prisma.movimientoTesoreria.findFirstOrThrow({ where: { pagoChoferId: pago } })).anulado).toBe(true);
    expect((await extractoChofer(ctx.ch)).saldo.toString()).toBe("165000");
    await anularAjuste(enContra, "Cargado por error", actor);
    expect((await extractoChofer(ctx.ch)).saldo.toString()).toBe("170000");
    // Un nuevo pago toma el número siguiente (el anulado conserva el suyo)
    const pago2 = await crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-03"), medio: "Efectivo", liquidacionIds: [liq], ajusteIds: [], adelantoIds: [] }, actor);
    expect((await prisma.pagoChofer.findUniqueOrThrow({ where: { id: pago2 } })).numero).toBe(2);
  });

  it("una liquidación pagada antes de la cuenta corriente también descuenta su pago", async () => {
    const liq = await liquidacionAprobada();
    await cambiarEstadoLiquidacion(liq, "PAGADA", actor, { fechaPago: d("2026-10-01"), medioPago: "Efectivo" });
    const cc = await extractoChofer(ctx.ch);
    expect([cc.saldo.toString(), cc.movimientos.map((m) => m.tipo)]).toEqual(["0", ["LIQUIDACION", "PAGO"]]);
    // Filtro por fechas: saldo anterior
    const f = await extractoChofer(ctx.ch, d("2026-10-01"), null);
    expect([f.saldoAnterior.toString(), f.movimientos.length]).toEqual(["200000", 1]);
  });

  it("talonarios: numeración propia por comprobante, sin repetir ni volver atrás", async () => {
    const t = await listarTalonarios();
    expect(t.map((x) => x.codigo)).toEqual(["LIQUIDACION", "ADELANTO", "AJUSTE_CHOFER", "PAGO_CHOFER", "ORDEN_COMPRA", "RECEPCION", "COBRANZA", "PAGO_PROVEEDOR"]);
    const a1 = await crearAjuste({ choferId: ctx.ch, fecha: d("2026-09-20"), tipo: "A_FAVOR", concepto: "x", importe: "1" }, actor);
    await expect(fijarProximo("AJUSTE_CHOFER", 1, actor)).rejects.toThrow(/mayor al último usado/);
    await fijarProximo("AJUSTE_CHOFER", 150, actor);
    const a2 = await crearAjuste({ choferId: ctx.ch, fecha: d("2026-09-20"), tipo: "A_FAVOR", concepto: "y", importe: "1" }, actor);
    const nums = (await prisma.ajusteChofer.findMany({ where: { id: { in: [a1, a2] } }, orderBy: { id: "asc" } })).map((x) => numeroComprobante("AJUSTE_CHOFER", x.numero));
    expect(nums).toEqual(["AJ-00001", "AJ-00150"]);
    // La liquidación también sale del talonario
    await fijarProximo("LIQUIDACION", 500, actor);
    const liq = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq } })).numero).toBe(500);
  });

  it("la revisada ya está en la cuenta corriente, pero se paga recién aprobada; pendiente de liquidar (FB-034/FB-040)", async () => {
    const antes = await pendienteDeLiquidar(ctx.ch);
    expect([antes.viajes, antes.comisionEstimada.toString(), antes.borradores.length]).toEqual([2, "200000", 0]);
    const liq = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    const p1 = await pendienteDeLiquidar(ctx.ch);
    expect([p1.viajes, p1.borradores.map((b) => b.id)]).toEqual([0, [liq]]);
    expect((await extractoChofer(ctx.ch)).saldo.toString()).toBe("0"); // en borrador todavía no cuenta
    await cambiarEstadoLiquidacion(liq, "REVISADA", actor);
    expect((await extractoChofer(ctx.ch)).saldo.toString()).toBe("200000");
    // Revisada: figura en la cuenta, espera la aprobación y todavía no se puede pagar
    expect((await pendienteDeLiquidar(ctx.ch)).revisadas.map((l) => l.id)).toEqual([liq]);
    expect((await pendientesDePago(ctx.ch)).liquidaciones).toHaveLength(0);
    await expect(crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-01"), medio: "Efectivo", liquidacionIds: [liq], ajusteIds: [], adelantoIds: [] }, actor)).rejects.toThrow();
    await cambiarEstadoLiquidacion(liq, "APROBADA", actor);
    expect((await pendientesDePago(ctx.ch)).liquidaciones.map((l) => l.id)).toEqual([liq]);
    const pago = await crearPagoChofer({ choferId: ctx.ch, fecha: d("2026-10-01"), medio: "Efectivo", liquidacionIds: [liq], ajusteIds: [], adelantoIds: [] }, actor);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq } })).estado).toBe("PAGADA");
    expect((await extractoChofer(ctx.ch)).saldo.toString()).toBe("0");
    expect(pago).toBeGreaterThan(0);
  });

  it("revisar y aprobar son permisos distintos: Logística revisa, la aprobación queda para otro rol (FB-040)", async () => {
    const { MODULOS, permisosInicialesDeRol } = await import("@/lib/permisos-catalogo");
    expect(MODULOS.find((m) => m.codigo === "liquidaciones")?.acciones).toEqual(expect.arrayContaining(["revisar", "aprobar"]));
    const logistica = permisosInicialesDeRol("LOGISTICA");
    expect(logistica).toContain("liquidaciones.revisar");
    expect(logistica).not.toContain("liquidaciones.aprobar");
    expect(permisosInicialesDeRol("ADMINISTRACION")).toEqual(expect.arrayContaining(["liquidaciones.revisar", "liquidaciones.aprobar"]));
  });
});
