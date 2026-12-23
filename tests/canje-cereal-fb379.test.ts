// FB-379: canje de cereal por combustible: crédito del canje, cargas a cuenta, recibos, 10 % a cobrar; carga masiva del PDF.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { Decimal } from "decimal.js";
import { anularMovimientoAcopio, crearAcopio, ingresoAcopio, salidaAcopio } from "@/lib/flota/acopio";
import { anularMovimientoCanje, calcularCanje, registrarCanje, registrarCobroRetencion, registrarReciboCanje, saldosCanje } from "@/lib/flota/canjes";
import { confirmarImportacionCargas, dominioDe, leerRenglonesCargas, prepararImportacionCargas } from "@/lib/flota/importarCargas";
import { adminId, limpiar } from "./helpers";

const PDF = `CAMPO FERTIL SRL
Fecha Número Producto cantidad Importe Fac. A N° Obs.
18/11/2026 R 0065-00021576 GAS OIL 300,0000 $ 721.380,00 Mauricio Echaniz - AB 092 TC
19/11/2026 R 0065-00021616 GAS OIL 2.500,0000 $ 6.011.500,00 Bahima Ignacio Cisterna Lecar
20/11/2026 R 0065-00021645 GAS OIL 200,0000 $ 480.920,00 rojas julio- meb 422
23/11/2026 R 0065-00021718 UREA OPTI-BLUE 32 X 20 LTS1,00 $ 45.200,00 61-2864 Rojas Julio AB092TC
09/12/2026 R 0065-00022176 GAS OIL 60,0000 Sin Facturar Sergio Ramallo Bidones
61-2862`;

describe("FB-379: canje de cereal", () => {
  let u = 0;
  beforeEach(async () => { await limpiar(); u = await adminId(); });

  it("calcula el crédito: subtotal + IVA 10,5 % − comisión 1 % + IVA 21 % − 10 %", () => {
    const c = calcularCanje("100", "300000"); // 30.000.000
    expect([c.subtotal, c.iva, c.total, c.comision, c.comisionIva, c.retencion, c.neto].map((d) => d.toNumber())).toEqual([30000000, 3150000, 33150000, 300000, 63000, 3000000, 29787000]);
  });

  it("canje, cargas a cuenta, recibo que las cubre, cobro del 10 % y saldos", async () => {
    const a = await crearAcopio({ nombre: "Tanque FB379" }, u); // FB-473: con el nombre del proveedor, se tomaría solo
    if (!a.ok) throw new Error(a.error);
    const prov = await prisma.proveedor.create({ data: { razonSocial: "Leveal FB379" } });
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const cj = await registrarCanje({ fecha: "2026-11-01", proveedorId: String(prov.id), cultivoId: String(soja.id), toneladas: "100", precioTonelada: "300.000" }, u);
    if (!cj.ok) throw new Error(cj.error);
    expect(await ingresoAcopio(a.id, { fecha: "2026-11-02", litros: "1000", precioLitro: "2400", porCanje: "1" }, u)).toMatchObject({ ok: false, error: /proveedor/ });
    const i1 = await ingresoAcopio(a.id, { fecha: "2026-11-02", litros: "1000", precioLitro: "2400", porCanje: "1", proveedorId: String(prov.id) }, u);
    const i2 = await ingresoAcopio(a.id, { fecha: "2026-11-03", litros: "500", precioLitro: "2500", porCanje: "1", proveedorId: String(prov.id) }, u);
    if (!i1.ok || !i2.ok) throw new Error("ingreso");
    let [s] = await saldosCanje();
    expect([s.credito, s.cargas, s.sinRecibo, s.retencionPendiente, s.disponible].map((d) => d.toNumber())).toEqual([29787000, 3650000, 3650000, 3000000, 29787000]);
    // FB-422: facturas, pendiente de facturar y saldo en pesos (crédito − lo cargado)
    expect([s.facturado, s.sinFacturar, s.saldo].map((d) => d.toNumber())).toEqual([0, 3650000, 26137000]);
    // FB-436: el 10 % a cobrar en litros, al último precio cargado (2.500 $/l del 03/11): 3.000.000 / 2.500
    expect([s.precioLitroUltimo?.toNumber(), s.litrosRetencion?.toNumber()]).toEqual([2500, 1200]);
    await prisma.movimientoAcopio.update({ where: { id: i1.id }, data: { factura: "61-1" } });
    [s] = await saldosCanje();
    expect([s.facturado, s.sinFacturar, s.saldo, s.litrosFacturados].map((d) => d.toNumber())).toEqual([2400000, 1250000, 26137000, 1000]);
    // El proveedor hace un recibo por la primera carga (2.400.000)
    const rc = await registrarReciboCanje({ fecha: "2026-11-10", proveedorId: String(prov.id), cargaIds: [i1.id] }, u);
    if (!rc.ok) throw new Error(rc.error);
    expect(await registrarReciboCanje({ fecha: "2026-11-10", proveedorId: String(prov.id), cargaIds: [i1.id] }, u)).toMatchObject({ ok: false, error: /recibo/ });
    expect(await anularMovimientoAcopio(i1.id, u)).toMatchObject({ ok: false, error: /recibo/ });
    expect((await registrarCobroRetencion({ fecha: "2026-12-01", proveedorId: String(prov.id), monto: "1.000.000" }, u)).ok).toBe(true);
    [s] = await saldosCanje();
    expect([s.aplicado, s.disponible, s.sinRecibo, s.retencionPendiente].map((d) => d.toNumber())).toEqual([2400000, 27387000, 1250000, 2000000]);
    // Anular el recibo libera la carga
    expect((await anularMovimientoCanje(rc.id, u)).ok).toBe(true);
    [s] = await saldosCanje();
    expect([s.aplicado.toNumber(), s.sinRecibo.toNumber()]).toEqual([0, 3650000]);
  });

  it("lee el PDF del proveedor: renglones, dominios, cisternas, no combustibles y sin facturar", async () => {
    const f = leerRenglonesCargas(PDF);
    expect(f.map((x) => [x.fecha, x.producto, x.cantidad, x.importe])).toEqual([
      ["2026-11-18", "GAS OIL", "300,0000", "721.380,00"], ["2026-11-19", "GAS OIL", "2.500,0000", "6.011.500,00"], ["2026-11-20", "GAS OIL", "200,0000", "480.920,00"],
      ["2026-11-23", "UREA OPTI-BLUE 32 X 20 LTS", "1,00", "45.200,00"], ["2026-12-09", "GAS OIL", "60,0000", null],
    ]);
    expect([dominioDe("Mauricio Echaniz - AB 092 TC"), dominioDe("rojas julio- meb 422"), dominioDe("Gerard Fernando Tanque gentili"), dominioDe("Joaquin Neifert SW4")]).toEqual(["AB092TC", "MEB422", null, null]);
    // Con los equipos y la cisterna cargados
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB092TC", estadoId: disp.id } });
    const a = await crearAcopio({ nombre: "LEVEAL" }, u), c = await crearAcopio({ nombre: "CISTERNA LECAR", tipo: "CISTERNA" }, u);
    if (!a.ok || !c.ok) throw new Error("acopio");
    const prov = await prisma.proveedor.create({ data: { razonSocial: "Leveal FB379" } });
    // Si esa carga ya está en el camión (cargada desde Combustible), se marca como ya cargada
    const { crearCarga } = await import("@/lib/flota/combustible");
    const k = await crearCarga({ fecha: "2026-11-18", equipoId: String(eq.id), litros: "300", precioLitro: "2400", tanqueLleno: false }, u);
    if (!k.ok) throw new Error(JSON.stringify(k.errores));
    const p0 = await prepararImportacionCargas(a.id, PDF);
    if ("error" in p0) throw new Error(p0.error);
    expect([p0.filas[0].yaCargada, p0.filas[0].destino]).toEqual([true, "SALTEAR"]);
    await prisma.cargaCombustible.update({ where: { id: k.id }, data: { activo: false } });
    const p = await prepararImportacionCargas(a.id, PDF);
    if ("error" in p) throw new Error(p.error);
    expect(p.filas.map((x) => [x.destino, x.equipoId ? Number(x.equipoId) : null, x.cisternaId ? Number(x.cisternaId) : null, x.precioLitro])).toEqual([
      ["EQUIPO", eq.id, null, "2404.6"], ["CISTERNA", null, c.id, "2404.6"], ["OTRO", null, null, "2404.6"], ["GASTO", eq.id, null, "45200"], ["OTRO", null, null, "2404.6"],
    ]);
    // Sin stock no se registra nada
    expect(await confirmarImportacionCargas(a.id, p.filas, { porCanje: false, proveedorId: "" }, u)).toMatchObject({ ok: false, error: /No alcanza: las cargas suman/ });
    // FB-393: a cuenta del canje, los litros que faltan se estiman con el crédito; sin crédito suficiente, no se registra
    expect(await confirmarImportacionCargas(a.id, p.filas, { porCanje: true, proveedorId: String(prov.id) }, u)).toMatchObject({ ok: false, error: /No alcanza el canje/ });
    expect(await prisma.movimientoAcopio.count({ where: { acopioId: a.id } })).toBe(0);
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    await registrarCanje({ fecha: "2026-11-01", proveedorId: String(prov.id), cultivoId: String(soja.id), toneladas: "100", precioTonelada: "300.000" }, u);
    await ingresoAcopio(a.id, { fecha: "2026-11-01", litros: "1000", precioLitro: "2300" }, u);
    const r = await confirmarImportacionCargas(a.id, p.filas, { porCanje: true, proveedorId: String(prov.id) }, u);
    expect(r).toMatchObject({ ok: true, hechas: 5, errores: [] });
    // FB-400: el canje entra como ingreso estimado en SU fecha, por su crédito al precio del gasoil común de los remitos
    const cj = await prisma.canjeCereal.findFirstOrThrow({ where: { tipo: "CANJE" } });
    const est = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: a.id, comprobante: `Canje ${cj.id} (estimado)` } });
    const lEst = new Decimal(cj.monto.toString()).div("2404.6").toDecimalPlaces(2, Decimal.ROUND_DOWN).toNumber();
    expect([Number(est.litros), Number(est.precioLitro), est.porCanje, est.fecha.toISOString().slice(0, 10)]).toEqual([lEst, 2404.6, false, "2026-11-01"]);
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: a.id } })).litros)).toBeCloseTo(1000 + lEst - 3060, 2);
    const sal = await prisma.movimientoAcopio.findMany({ where: { acopioId: a.id, tipo: "SALIDA" }, orderBy: { id: "asc" } });
    expect(sal.map((m) => [Number(m.litros), Number(m.precioLitro), m.porCanje, m.proveedorId === prov.id, m.comprobante])).toEqual([
      [-300, 2404.6, true, true, "R 0065-00021576"], [-2500, 2404.6, true, true, "R 0065-00021616"], [-200, 2404.6, true, true, "R 0065-00021645"], [-60, 2404.6, true, true, "R 0065-00022176"],
    ]);
    expect(Number((await prisma.cargaCombustible.findFirstOrThrow({ where: { equipoId: eq.id, activo: true } })).precioLitro)).toBe(2404.6);
    expect((await prisma.gastoFlota.findFirstOrThrow({ where: { equipoId: eq.id } })).importe.toString()).toBe("45200");
    // FB-409: la urea también queda como movimiento del acopio (sin litros), a cuenta del canje, y descuenta del crédito
    const ins = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: a.id, tipo: "INSUMO" } });
    expect([Number(ins.litros), Number(ins.importe), ins.porCanje, ins.producto, ins.comprobante, ins.gastoFlotaId !== null]).toEqual([0, -45200, true, "UREA OPTI-BLUE 32 X 20 LTS", "R 0065-00021718", true]);
    const sc = (await saldosCanje()).find((x) => x.proveedorId === prov.id)!;
    expect(sc.cargas.toNumber()).toBeCloseTo(3060 * 2404.6 + 45200, 2);
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: c.id } })).litros)).toBe(2500);
    // Importar de nuevo: todo aparece como ya cargado
    const p2 = await prepararImportacionCargas(a.id, PDF);
    if ("error" in p2) throw new Error(p2.error);
    expect(p2.filas.every((x) => x.yaCargada && x.destino === "SALTEAR")).toBe(true);
  });
});

describe("FB-412: el recibo aplica un monto a cada factura (pagos en partes)", () => {
  it("parcial, después el resto: la factura queda pagada y sus cargas cubiertas", async () => {
    await limpiar();
    const u = await adminId();
    const { facturasCanje } = await import("@/lib/flota/canjes");
    const prov = await prisma.proveedor.create({ data: { razonSocial: "Leveal 412" } });
    const a = await crearAcopio({ nombre: "LEVEAL 412" }, u);
    if (!a.ok) throw new Error(a.error);
    await ingresoAcopio(a.id, { fecha: "2026-11-01", litros: "1000", precioLitro: "1000" }, u);
    for (const l of ["100", "200"]) expect(await salidaAcopio(a.id, { fecha: "2026-11-02", litros: l, destino: "OTRO", precioLitro: "1000", porCanje: "1", proveedorId: String(prov.id), factura: "61-1" }, u)).toMatchObject({ ok: true });
    let f = await facturasCanje(prov.id);
    expect(f.map((x) => [x.factura, x.total.toNumber(), x.saldo.toNumber(), x.cargas])).toEqual([["61-1", 300000, 300000, 2]]);
    expect(await registrarReciboCanje({ fecha: "2026-11-10", proveedorId: String(prov.id), facturas: [{ factura: "61-1", monto: "400.000" }] }, u)).toMatchObject({ ok: false, error: /le faltan/ });
    expect(await registrarReciboCanje({ fecha: "2026-11-10", proveedorId: String(prov.id), facturas: [{ factura: "61-1", monto: "100.000" }] }, u)).toMatchObject({ ok: true });
    f = await facturasCanje(prov.id);
    expect([f[0].aplicado.toNumber(), f[0].saldo.toNumber()]).toEqual([100000, 200000]);
    expect((await saldosCanje()).find((x) => x.proveedorId === prov.id)!.sinRecibo.toNumber()).toBe(200000);
    expect(await prisma.movimientoAcopio.count({ where: { factura: "61-1", canjeReciboId: { not: null } } })).toBe(0);
    const r2 = await registrarReciboCanje({ fecha: "2026-11-20", proveedorId: String(prov.id), facturas: [{ factura: "61-1", monto: "200000" }] }, u);
    expect(r2).toMatchObject({ ok: true });
    expect((await facturasCanje(prov.id))[0].saldo.toNumber()).toBe(0);
    expect(await prisma.movimientoAcopio.count({ where: { factura: "61-1", canjeReciboId: { not: null } } })).toBe(2);
    expect((await saldosCanje()).find((x) => x.proveedorId === prov.id)!.sinRecibo.toNumber()).toBe(0);
    // Anular el segundo recibo: vuelve a faltar lo suyo
    expect(await anularMovimientoCanje(r2.ok ? r2.id : 0, u)).toMatchObject({ ok: true });
    expect((await facturasCanje(prov.id))[0].saldo.toNumber()).toBe(200000);
  });
});
