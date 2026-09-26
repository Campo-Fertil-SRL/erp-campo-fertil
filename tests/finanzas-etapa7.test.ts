import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { nombreComprobante, resumenCuentaCorriente, totalMedios, totalesComprobante, tramoVencimiento, letraSegunCondicion } from "@/lib/finanzas/calculos";
import { emitirComprobanteCliente, anularComprobanteCliente, registrarCobranza, anularCobranza, imputarCobranza, pendientesVenta, viajesFacturables, type EntradaComprobanteCliente } from "@/lib/finanzas/ventas";
import { registrarComprobanteProveedor, registrarPago, anularPago, imputarPago, pendientesCompra, type EntradaComprobanteProveedor } from "@/lib/finanzas/proveedores";
import { cuentaCorrienteCliente, deudaClientes, deudaProveedores } from "@/lib/finanzas/cuentaCorriente";
import { saldosCuentas, transferirEntreCuentas, registrarMovimientoDirecto, anularMovimiento, movimientosCuenta } from "@/lib/finanzas/tesoreria";
import { Decimal } from "decimal.js";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("cálculos de finanzas", () => {
  it("totales, nombre del comprobante, letra y medios", () => {
    const t = totalesComprobante([{ cantidad: "1", precioUnitario: "1000000", alicuotaIva: "21" }, { cantidad: "2", precioUnitario: "333.335", alicuotaIva: "10.5" }], "1500");
    expect([t.subtotal.toString(), t.iva.toString(), t.total.toString()]).toEqual(["1000666.67", "210070", "1212236.67"]);
    expect(nombreComprobante({ tipo: "FACTURA", letra: "A", puntoVenta: 3, numero: 125 })).toBe("FA A 0003-00000125");
    expect([letraSegunCondicion("RI"), letraSegunCondicion("MONOTRIBUTO"), letraSegunCondicion(null)]).toEqual(["A", "B", "B"]);
    const m = totalMedios([{ medio: "TRANSFERENCIA", importe: "1000", cuentaId: 1 }, { medio: "RETENCION", importe: "50.5", cuentaId: null }]);
    expect(m.ok && m.total.toString()).toBe("1050.5");
    expect(totalMedios([{ medio: "EFECTIVO", importe: "10", cuentaId: null }]).ok).toBe(false);
  });
  it("cuenta corriente: saldo anterior + débitos − créditos, y tramos de vencimiento", () => {
    const D = (x: number) => new Decimal(x);
    const r = resumenCuentaCorriente([
      { id: "a", fecha: d("2026-08-10"), tipo: "FACTURA", descripcion: "", debito: D(1000), credito: D(0) },
      { id: "b", fecha: d("2026-08-20"), tipo: "COBRANZA", descripcion: "", debito: D(0), credito: D(400) },
      { id: "c", fecha: d("2026-09-05"), tipo: "FACTURA", descripcion: "", debito: D(500), credito: D(0) },
      { id: "e", fecha: d("2026-09-10"), tipo: "NOTA_CREDITO", descripcion: "", debito: D(0), credito: D(100) },
    ], d("2026-09-01"), d("2026-09-30"));
    expect([r.anterior, r.debitos, r.creditos, r.actual].map(String)).toEqual(["600", "500", "100", "1000"]);
    expect(r.movimientos.map((m) => m.saldo.toString())).toEqual(["1100", "1000"]);
    const hoy = d("2026-09-26");
    expect([tramoVencimiento(null, hoy), tramoVencimiento(d("2026-09-30"), hoy), tramoVencimiento(d("2026-09-10"), hoy), tramoVencimiento(d("2026-06-01"), hoy)]).toEqual(["A_VENCER", "A_VENCER", "1_30", "MAS_90"]);
  });
});

describe("facturación, cobranzas, pagos y tesorería", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  const factura = (o: Partial<EntradaComprobanteCliente> = {}): EntradaComprobanteCliente => ({
    tipo: "FACTURA", letra: "A", puntoVenta: "1", numero: "", fecha: "2026-09-01", vencimiento: "2026-10-01", clienteId: String(ctx.cli), concepto: "", otrosImpuestos: "",
    comprobanteAsociadoId: "", viajeIds: [], alicuotaViajes: "21", lineas: [], ...o,
  });
  const compra = (o: Partial<EntradaComprobanteProveedor> = {}): EntradaComprobanteProveedor => ({
    tipo: "FACTURA", letra: "A", puntoVenta: "5", numero: "1234", fecha: "2026-09-02", vencimiento: "2026-09-20", proveedorId: String(ctx.prov), ordenCompraId: "", concepto: "Repuestos", centroCosto: "FLOTA",
    neto: "100.000", iva: "21.000", otrosImpuestos: "3.000", comprobanteAsociadoId: "", ...o,
  });
  const viaje = (numeroTn: number, importe: string, estado = "FINALIZADO", clienteId = ctx.cli) =>
    prisma.viaje.create({ data: { fecha: d("2026-08-2" + numeroTn), clienteId, origenId: ctx.lug, destinoId: ctx.lug2, estado, importe, toneladas: "30", toneladasDestino: String(29 + numeroTn / 10) } });

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Cerealera del Litoral SA", condicionFiscal: "RI" } })).id;
    ctx.cli2 = (await prisma.cliente.create({ data: { razonSocial: "Otro cliente" } })).id;
    ctx.prov = (await prisma.proveedor.create({ data: { razonSocial: "Repuestos Norte SRL" } })).id;
    ctx.lug = (await prisma.lugar.create({ data: { nombre: "Villaguay" } })).id;
    ctx.lug2 = (await prisma.lugar.create({ data: { nombre: "Puerto Rosario" } })).id;
    ctx.caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja", tipo: "CAJA", saldoInicial: "50000" } })).id;
    ctx.banco = (await prisma.cuentaTesoreria.create({ data: { nombre: "Banco Nación", tipo: "BANCO" } })).id;
  });

  it("factura viajes finalizados una sola vez; anular los libera", async () => {
    const v1 = await viaje(1, "1500000"), v2 = await viaje(2, "1200000"), enCurso = await viaje(3, "900000", "EN_VIAJE"), ajeno = await viaje(4, "100", "FINALIZADO", ctx.cli2);
    expect((await viajesFacturables(ctx.cli)).map((v) => v.id)).toEqual([v1.id, v2.id]);
    const mal = await emitirComprobanteCliente(factura({ viajeIds: [String(v1.id), String(enCurso.id), String(ajeno.id)] }), actor);
    expect(mal.ok).toBe(false);
    const r = await emitirComprobanteCliente(factura({ viajeIds: [String(v1.id), String(v2.id)], lineas: [{ descripcion: "Estadía en puerto", cantidad: "1", precioUnitario: "50.000", alicuotaIva: "21" }] }), actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const c = await prisma.comprobanteCliente.findUniqueOrThrow({ where: { id: r.id }, include: { items: true, viajes: true } });
    expect([nombreComprobante(c), c.subtotal.toString(), c.iva.toString(), c.total.toString(), c.items.length, c.viajes.length]).toEqual(["FA A 0001-00000001", "2750000", "577500", "3327500", 3, 2]);
    expect(c.items[0].descripcion).toContain("Villaguay → Puerto Rosario");
    const otra = await emitirComprobanteCliente(factura({ viajeIds: [String(v1.id)] }), actor);
    expect(otra.ok).toBe(false);
    if (!otra.ok) expect(otra.errores.viajes).toContain("ya está facturado");
    // número manual repetido
    const rep = await emitirComprobanteCliente(factura({ numero: "1", lineas: [{ descripcion: "x", cantidad: "1", precioUnitario: "1", alicuotaIva: "21" }] }), actor);
    expect(rep.ok).toBe(false);
    expect((await anularComprobanteCliente(r.id, "Error de tarifa", actor)).ok).toBe(true);
    expect((await viajesFacturables(ctx.cli)).length).toBe(2);
    const r2 = await emitirComprobanteCliente(factura({ viajeIds: [String(v1.id)] }), actor);
    if (!r2.ok) throw new Error(JSON.stringify(r2.errores));
    expect((await prisma.comprobanteCliente.findUniqueOrThrow({ where: { id: r2.id } })).numero).toBe(2);
  });

  it("cobranza con varios medios, imputación parcial, saldo a cuenta y anulación", async () => {
    const f1 = await emitirComprobanteCliente(factura({ lineas: [{ descripcion: "Fletes agosto", cantidad: "1", precioUnitario: "1000000", alicuotaIva: "21" }] }), actor);
    const f2 = await emitirComprobanteCliente(factura({ fecha: "2026-09-10", vencimiento: "2026-10-10", lineas: [{ descripcion: "Fletes septiembre", cantidad: "1", precioUnitario: "500000", alicuotaIva: "21" }] }), actor);
    if (!f1.ok || !f2.ok) throw new Error();
    const sinCuenta = await registrarCobranza({ fecha: "2026-09-15", clienteId: String(ctx.cli), observaciones: "", medios: [{ medio: "TRANSFERENCIA", importe: "100", cuentaId: "" }], imputaciones: [] }, actor);
    expect(sinCuenta.ok).toBe(false);
    const deMas = await registrarCobranza({ fecha: "2026-09-15", clienteId: String(ctx.cli), observaciones: "", medios: [{ medio: "TRANSFERENCIA", importe: "2000000", cuentaId: String(ctx.banco) }], imputaciones: [{ comprobanteId: String(f1.id), importe: "1300000" }] }, actor);
    expect(deMas.ok).toBe(false);
    const cob = await registrarCobranza({
      fecha: "2026-09-15", clienteId: String(ctx.cli), observaciones: "",
      medios: [{ medio: "TRANSFERENCIA", importe: "1.000.000", cuentaId: String(ctx.banco) }, { medio: "RETENCION", importe: "10.000", cuentaId: "" }, { medio: "EFECTIVO", importe: "300.000", cuentaId: String(ctx.caja) }],
      imputaciones: [{ comprobanteId: String(f1.id), importe: "1.210.000" }, { comprobanteId: String(f2.id), importe: "50.000" }],
    }, actor);
    if (!cob.ok) throw new Error(JSON.stringify(cob.errores));
    const pend = await pendientesVenta({ clienteId: ctx.cli });
    expect(pend.map((p) => [p.comprobante.id, p.pendiente.toString()])).toEqual([[f1.id, "0"], [f2.id, "555000"]]);
    const cc = await cuentaCorrienteCliente(ctx.cli, null, null);
    expect(cc.actual.toString()).toBe("505000"); // 1.815.000 facturado − 1.310.000 cobrado (50.000 a cuenta)
    const saldos = await saldosCuentas();
    expect(saldos.map((s) => [s.cuenta.nombre, s.saldo.toString()])).toEqual([["Banco Nación", "1000000"], ["Caja", "350000"]]);
    // imputar el saldo a cuenta (50.000) y no más
    expect((await imputarCobranza(cob.id, [{ comprobanteId: String(f2.id), importe: "60000" }], actor)).ok).toBe(false);
    expect((await imputarCobranza(cob.id, [{ comprobanteId: String(f2.id), importe: "50000" }], actor)).ok).toBe(true);
    expect((await pendientesVenta({ ids: [f2.id] }))[0].pendiente.toString()).toBe("505000");
    // una factura con cobranzas no se anula
    expect((await anularComprobanteCliente(f1.id, "x", actor)).ok).toBe(false);
    expect((await anularCobranza(cob.id, "Transferencia rechazada", actor)).ok).toBe(true);
    expect((await pendientesVenta({ ids: [f1.id] }))[0].pendiente.toString()).toBe("1210000");
    expect((await saldosCuentas()).map((s) => s.saldo.toString())).toEqual(["0", "50000"]);
  });

  it("nota de crédito asociada reduce el pendiente y no puede superarlo; deuda por antigüedad", async () => {
    const dias = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const f = await emitirComprobanteCliente(factura({ fecha: dias(-100), vencimiento: dias(-75), lineas: [{ descripcion: "Fletes", cantidad: "1", precioUnitario: "100000", alicuotaIva: "21" }] }), actor);
    if (!f.ok) throw new Error();
    const nc = (monto: string) => emitirComprobanteCliente(factura({ tipo: "NOTA_CREDITO", fecha: dias(-1), comprobanteAsociadoId: String(f.id), vencimiento: "", lineas: [{ descripcion: "Bonificación", cantidad: "1", precioUnitario: monto, alicuotaIva: "21" }] }), actor);
    expect((await nc("200000")).ok).toBe(false);
    const ok = await nc("10000");
    if (!ok.ok) throw new Error(JSON.stringify(ok.errores));
    expect((await pendientesVenta({ ids: [f.id] }))[0].pendiente.toString()).toBe("108900");
    const deuda = await deudaClientes();
    expect(deuda.map((x) => [x.nombre, x.saldo.toString(), x.vencido.toString(), x.porTramo["61_90"].toString()])).toEqual([["Cerealera del Litoral SA", "108900", "108900", "108900"]]);
  });

  it("facturas de proveedor: no se cargan dos veces; pago parcial, anticipo imputado después y anulación", async () => {
    const c = await registrarComprobanteProveedor(compra(), actor);
    if (!c.ok) throw new Error(JSON.stringify(c.errores));
    expect((await prisma.comprobanteProveedor.findUniqueOrThrow({ where: { id: c.id } })).total.toString()).toBe("124000");
    expect((await registrarComprobanteProveedor(compra(), actor)).ok).toBe(false);
    const p = await registrarPago({ fecha: "2026-09-10", proveedorId: String(ctx.prov), observaciones: "", medios: [{ medio: "TRANSFERENCIA", importe: "100000", cuentaId: String(ctx.banco) }, { medio: "RETENCION", importe: "4000", cuentaId: "" }], imputaciones: [{ comprobanteId: String(c.id), importe: "104000" }] }, actor);
    if (!p.ok) throw new Error(JSON.stringify(p.errores));
    expect((await pendientesCompra({ proveedorId: ctx.prov }))[0].pendiente.toString()).toBe("20000");
    const anticipo = await registrarPago({ fecha: "2026-09-11", proveedorId: String(ctx.prov), observaciones: "Anticipo", medios: [{ medio: "EFECTIVO", importe: "30000", cuentaId: String(ctx.caja) }], imputaciones: [] }, actor);
    if (!anticipo.ok) throw new Error();
    expect((await imputarPago(anticipo.id, [{ comprobanteId: String(c.id), importe: "20000" }], actor)).ok).toBe(true);
    const deuda = await deudaProveedores();
    expect(deuda.map((x) => [x.saldo.toString(), x.comprobantesPendientes])).toEqual([["-10000", 0]]); // 10.000 a favor de la empresa
    expect((await saldosCuentas()).map((s) => s.saldo.toString())).toEqual(["-100000", "20000"]);
    expect((await anularPago(p.id, "Error", actor)).ok).toBe(true);
    expect((await pendientesCompra({ proveedorId: ctx.prov }))[0].pendiente.toString()).toBe("104000");
  });

  it("factura de proveedor vinculada a una orden de compra: advierte si supera el neto de la orden", async () => {
    const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
    const oc = await prisma.ordenCompra.create({ data: { fecha: d("2026-09-01"), estado: "RECIBIDA", proveedorId: ctx.prov, depositoId: dep.id, subtotal: "100000", iva: "21000", total: "121000" } });
    const ok = await registrarComprobanteProveedor(compra({ ordenCompraId: String(oc.id) }), actor);
    expect(ok.ok && ok.advertencia).toBeUndefined();
    const mas = await registrarComprobanteProveedor(compra({ numero: "1235", ordenCompraId: String(oc.id), neto: "5000", iva: "1050", otrosImpuestos: "" }), actor);
    expect(mas.ok && mas.advertencia).toContain("supera el neto");
    const otraProv = await prisma.proveedor.create({ data: { razonSocial: "Otro" } });
    expect((await registrarComprobanteProveedor(compra({ proveedorId: String(otraProv.id), ordenCompraId: String(oc.id) }), actor)).ok).toBe(false);
  });

  it("tesorería: transferencias, gastos directos y anulación de las dos patas", async () => {
    const t = await transferirEntreCuentas({ fecha: "2026-09-05", desdeId: String(ctx.caja), haciaId: String(ctx.banco), importe: "20.000", descripcion: "Depósito" }, actor);
    if (!t.ok) throw new Error(JSON.stringify(t.errores));
    const g = await registrarMovimientoDirecto({ fecha: "2026-09-06", cuentaId: String(ctx.banco), tipo: "GASTO", categoria: "COMISION_BANCARIA", importe: "1.500", descripcion: "Mantenimiento de cuenta" }, actor);
    if (!g.ok) throw new Error();
    expect((await saldosCuentas()).map((s) => [s.cuenta.nombre, s.saldo.toString()])).toEqual([["Banco Nación", "18500"], ["Caja", "30000"]]);
    const mc = await movimientosCuenta(ctx.banco, d("2026-09-06"), null);
    expect([mc.anterior.toString(), mc.egresos.toString(), mc.actual.toString()]).toEqual(["20000", "1500", "18500"]);
    const mov = await prisma.movimientoTesoreria.findFirstOrThrow({ where: { transferenciaId: t.id, cuentaId: ctx.caja } });
    expect((await anularMovimiento(mov.id, "Cargado dos veces", actor)).ok).toBe(true);
    expect((await saldosCuentas()).map((s) => s.saldo.toString())).toEqual(["-1500", "50000"]);
    expect((await transferirEntreCuentas({ fecha: "2026-09-05", desdeId: String(ctx.caja), haciaId: String(ctx.caja), importe: "1", descripcion: "" }, actor)).ok).toBe(false);
  });
});
