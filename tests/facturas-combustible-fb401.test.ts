import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { asignarFactura, completarRemito, crearAcopio, ingresoAcopio, insumoAcopio, salidaAcopio, ultimosPreciosAcopio, ultimosPreciosInsumos } from "@/lib/flota/acopio";
import { completarFacturas, facturasPorPosicion, type ItemPdf } from "@/lib/flota/importarCargas";
import { adminId, limpiar } from "./helpers";

describe("FB-401: facturas de las celdas combinadas del PDF", () => {
  it("cada número se queda con el grupo de renglones centrado en él; en las páginas siguientes sigue la columna", () => {
    const fila = (y: number, rem: string, extra: ItemPdf[] = []): ItemPdf[] => [{ s: "18/11/2026", x: 28, y }, { s: `R 0065-${rem}`, x: 70, y }, ...extra];
    const p1: ItemPdf[] = [{ s: "Fac. A N°", x: 364, y: 745 },
      ...fila(732, "00000001"), ...fila(720, "00000002"), ...fila(708, "00000003"), { s: "61-2862", x: 372, y: 720 }, // grupo de 3, centrado en el 2°
      ...fila(696, "00000004", [{ s: "61-2863", x: 372, y: 696 }]), // una sola fila
      ...fila(684, "00000005"), ...fila(672, "00000006"), { s: "61-2862", x: 372, y: 678 }, // grupo de 2: el número queda entre las dos
      ...fila(660, "00000007", [{ s: "Sin Facturar", x: 300, y: 660 }])];
    const p2: ItemPdf[] = [...fila(700, "00000008"), { s: "61-2900", x: 372, y: 700 }];
    const r = facturasPorPosicion([p1, p2]);
    expect(r.map((x) => [x.remito.slice(-1), x.factura])).toEqual([["1", "61-2862"], ["2", "61-2862"], ["3", "61-2862"], ["4", "61-2863"], ["5", "61-2862"], ["6", "61-2862"], ["7", null], ["8", "61-2900"]]);
    // Se completa la del texto (el mismo remito dos veces: en orden)
    const filas = completarFacturas([{ remito: "0065-00000001", factura: "" }, { remito: "0065-00000004", factura: "61-9999" }], r);
    expect(filas.map((f) => f.factura)).toEqual(["61-2862", "61-9999"]);
  });
});

describe("FB-402/403/404: producto, último precio, remito y factura de las cargas", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("carga con producto y precio; último precio por producto; remito después; factura a varias", async () => {
    const r = await crearAcopio({ nombre: "LEVEAL" }, actor);
    if (!r.ok) throw new Error(r.error);
    await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "2000" }, actor);
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "100", destino: "EQUIPO", equipoId: String(eq.id), producto: "GAS OIL", precioLitro: "2404,6" }, actor)).toMatchObject({ ok: true });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-03", litros: "50", destino: "EQUIPO", equipoId: String(eq.id), producto: "EURO", precioLitro: "2712", comprobante: "0065-00022176" }, actor)).toMatchObject({ ok: true });
    expect(await ultimosPreciosAcopio(r.id)).toEqual({ "GAS OIL": 2404.6, EURO: 2712 });
    const [s1, s2] = await prisma.movimientoAcopio.findMany({ where: { tipo: "SALIDA" }, orderBy: { id: "asc" } });
    expect([s1.producto, s1.comprobante, s2.comprobante, Number(s1.importe)]).toEqual(["GAS OIL", null, "R 0065-00022176", -240460]);
    // El remito se completa después
    expect(await completarRemito(s1.id, "0065-00022168", actor)).toMatchObject({ ok: true });
    // La factura a las dos juntas
    expect(await asignarFactura([s1.id, s2.id], " 61-2934 ", actor)).toEqual({ asignadas: 2, errores: [] });
    const ms = await prisma.movimientoAcopio.findMany({ where: { tipo: "SALIDA" }, orderBy: { id: "asc" } });
    expect(ms.map((m) => [m.comprobante, m.factura])).toEqual([["R 0065-00022168", "61-2934"], ["R 0065-00022176", "61-2934"]]);
    // FB-410: se puede quitar (desafectar) la factura
    expect(await asignarFactura([s2.id], "", actor)).toEqual({ asignadas: 1, errores: [] });
    expect((await prisma.movimientoAcopio.findUniqueOrThrow({ where: { id: s2.id } })).factura).toBeNull();
    // Otro insumo: gasto del equipo con su precio; el último queda para la próxima
    expect(await insumoAcopio(r.id, { fecha: "2026-12-04", insumo: "urea opti-blue", cantidad: "2", precioUnitario: "45.200", equipoId: String(eq.id), comprobante: "0065-1" }, actor)).toEqual({ ok: true });
    const g = await prisma.gastoFlota.findFirstOrThrow({ where: { equipoId: eq.id } });
    expect([g.descripcion, Number(g.importe), g.numeroFactura]).toEqual(["UREA OPTI-BLUE × 2", 90400, "R 0065-1"]);
    expect(await ultimosPreciosInsumos()).toEqual({ "UREA OPTI-BLUE": 45200 });
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: r.id } })).litros)).toBe(850); // el insumo no mueve litros
    // FB-409: queda como movimiento INSUMO ligado al gasto; anularlo anula el gasto
    const ins = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "INSUMO" } });
    expect([ins.gastoFlotaId, Number(ins.importe), ins.comprobante]).toEqual([g.id, -90400, "R 0065-1"]);
    const { anularMovimientoAcopio, borrarMovimientosAcopio } = await import("@/lib/flota/acopio");
    expect(await anularMovimientoAcopio(ins.id, actor)).toMatchObject({ ok: true });
    expect((await prisma.gastoFlota.findUniqueOrThrow({ where: { id: g.id } })).activo).toBe(false);
    expect(await borrarMovimientosAcopio([ins.id], actor)).toEqual({ borrados: 1, errores: [] });
    expect(await prisma.gastoFlota.count({ where: { id: g.id } })).toBe(0);
  });
});

describe("FB-408: saldo por fecha", () => {
  beforeEach(async () => { await limpiar(); });
  it("sigue el orden de las fechas aunque los movimientos se hayan cargado en otro orden", async () => {
    const actor = await adminId();
    const { saldosPorFecha } = await import("@/lib/flota/acopio");
    const r = await crearAcopio({ nombre: "T" }, actor);
    if (!r.ok) throw new Error(r.error);
    await ingresoAcopio(r.id, { fecha: "2026-12-10", litros: "1000", precioLitro: "2000" }, actor); // se carga primero, con fecha posterior
    await salidaAcopio(r.id, { fecha: "2026-12-01", litros: "300", destino: "OTRO" }, actor);
    await salidaAcopio(r.id, { fecha: "2026-12-05", litros: "200", destino: "OTRO" }, actor);
    const ms = await prisma.movimientoAcopio.findMany({ orderBy: { fecha: "asc" } });
    const s = await saldosPorFecha(r.id);
    expect(ms.map((m) => Number(s.get(m.id)))).toEqual([-300, -500, 500]);
  });

  it("FB-416: el saldo en plata y su equivalente en litros de gasoil común (el euro no lo distorsiona)", async () => {
    const actor = await adminId();
    const { saldosPorFecha, saldoEnPesos } = await import("@/lib/flota/acopio");
    const r = await crearAcopio({ nombre: "T" }, actor);
    if (!r.ok) throw new Error(r.error);
    await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "2000" }, actor);
    await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "100", precioLitro: "2100", producto: "GAS OIL", destino: "OTRO" }, actor);
    await salidaAcopio(r.id, { fecha: "2026-12-03", litros: "100", precioLitro: "2500", producto: "EURO", destino: "OTRO" }, actor);
    const ms = await prisma.movimientoAcopio.findMany({ orderBy: { fecha: "asc" } });
    const s = await saldosPorFecha(r.id, "importe");
    expect(ms.map((m) => Number(s.get(m.id)))).toEqual([2000000, 1790000, 1540000]);
    const t = await saldoEnPesos(r.id);
    expect(Number(t.pesos)).toBe(1540000);
    expect(Number(t.precioGasoil)).toBe(2100);
    expect(Number(t.litrosGasoil)).toBe(733);
  });
});

describe("FB-431: acopio de un proveedor", () => {
  beforeEach(async () => { await limpiar(); });
  it("los movimientos sin proveedor elegido llevan el del acopio (también a cuenta del canje)", async () => {
    const actor = await adminId();
    const { proveedorAcopio } = await import("@/lib/flota/acopio");
    const prov = await prisma.proveedor.create({ data: { razonSocial: "LEVEAL" } });
    const r = await crearAcopio({ nombre: "Tanque del galpón" }, actor); // FB-473: con otro nombre, no se deduce
    if (!r.ok) throw new Error(r.error);
    expect(await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "2000", porCanje: "1" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/proveedor/) });
    expect((await proveedorAcopio(r.id, String(prov.id), actor)).ok).toBe(true);
    expect((await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "2000", porCanje: "1" }, actor)).ok).toBe(true);
    expect((await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "10", destino: "OTRO", porCanje: "1" }, actor)).ok).toBe(true);
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "T-9", patente: "AA111BB", estadoId: disp.id } });
    expect((await insumoAcopio(r.id, { fecha: "2026-12-03", insumo: "UREA", cantidad: "1", precioUnitario: "45200", equipoId: String(eq.id) }, actor)).ok).toBe(true);
    const ms = await prisma.movimientoAcopio.findMany({ where: { acopioId: r.id }, orderBy: { id: "asc" } });
    expect(ms.map((m) => [m.tipo, m.proveedorId])).toEqual([["INGRESO", prov.id], ["SALIDA", prov.id], ["INSUMO", prov.id]]);
  });

  it("FB-473: sin el proveedor guardado, se toma el que se llama como el acopio o el de sus ingresos", async () => {
    const actor = await adminId();
    const { proveedorDelAcopio } = await import("@/lib/flota/acopio");
    const leveal = await prisma.proveedor.create({ data: { razonSocial: "LEVEAL S A" } });
    const r = await crearAcopio({ nombre: "LEVEAL" }, actor);
    if (!r.ok) throw new Error(r.error);
    const a = await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: r.id } });
    expect(await proveedorDelAcopio(a)).toEqual({ id: leveal.id, deducido: true });
    // los movimientos lo llevan sin elegirlo (también a cuenta del canje)
    expect((await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "2000", porCanje: "1" }, actor)).ok).toBe(true);
    expect((await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "10", destino: "OTRO" }, actor)).ok).toBe(true);
    expect((await prisma.movimientoAcopio.findMany({ where: { acopioId: r.id } })).map((m) => m.proveedorId)).toEqual([leveal.id, leveal.id]);
    // por los ingresos: un acopio con otro nombre cuyos ingresos son todos del mismo proveedor
    const otro = await prisma.proveedor.create({ data: { razonSocial: "Combustibles del Sur" } });
    const t = await crearAcopio({ nombre: "Tanque norte" }, actor);
    if (!t.ok) throw new Error(t.error);
    expect(await proveedorDelAcopio({ id: t.id, nombre: "Tanque norte", proveedorId: null })).toEqual({ id: null, deducido: false });
    await ingresoAcopio(t.id, { fecha: "2026-12-01", litros: "100", precioLitro: "2000", proveedorId: String(otro.id) }, actor);
    expect(await proveedorDelAcopio({ id: t.id, nombre: "Tanque norte", proveedorId: null })).toEqual({ id: otro.id, deducido: true });
    // si está guardado, manda el guardado
    expect(await proveedorDelAcopio({ ...a, proveedorId: otro.id })).toEqual({ id: otro.id, deducido: false });
  });
});
