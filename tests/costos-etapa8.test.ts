import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { repartir, sueldoProrrateado, kmPorOdometro, diasPeriodo } from "@/lib/costos/calculos";
import { analisisTransporte, estadoResultados } from "@/lib/costos/rentabilidad";
import { costoMaquinaPorHa } from "@/lib/costos/maquinaria";
import { registrarComprobanteProveedor } from "@/lib/finanzas/proveedores";
import { registrarMovimientoDirecto } from "@/lib/finanzas/tesoreria";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: Decimal | null | undefined) => x?.toString() ?? null;

describe("cálculos de costos", () => {
  it("reparte sin perder centavos y prorratea sueldos", () => {
    const r = repartir("100", new Map([["a", 1], ["b", 1], ["c", 1]]));
    expect([...r.values()].map(String).sort()).toEqual(["33.33", "33.33", "33.34"]);
    expect([...r.values()].reduce((a, x) => a.add(x), new Decimal(0)).toString()).toBe("100");
    expect([...repartir("350000", new Map([[1, 1000000], [2, 500000]])).values()].map(String)).toEqual(["233333.33", "116666.67"]);
    expect([...repartir("10", new Map([["x", 0], ["y", 0]])).values()].map(String)).toEqual(["5", "5"]);
    expect([sueldoProrrateado("300000", 15).toString(), diasPeriodo(d("2026-08-01"), d("2026-08-31"))]).toEqual(["150000", 31]);
    expect([kmPorOdometro([100500, 101500], 100000), kmPorOdometro([100500, 101500], null), kmPorOdometro([], 5)]).toEqual([1500, 1000, 0]);
  });
});

describe("rentabilidad integrada", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  const desde = d("2026-08-01"), hasta = d("2026-08-30");

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tipoC = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const tipoA = await prisma.tipoEquipo.findFirstOrThrow({ where: { categoria: "ACOPLADO" } });
    ctx.c1 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-01", patente: "AB111CD", estadoId: disp.id } })).id;
    ctx.c2 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-02", patente: "AB222CD", estadoId: disp.id } })).id;
    ctx.a1 = (await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tipoA.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } })).id;
    ctx.ch1 = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222", sueldoFijo: "300000" } })).id;
    ctx.ch2 = (await prisma.chofer.create({ data: { nombre: "Ana", apellido: "Gómez", dni: "20333444", sueldoFijo: "90000" } })).id;
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Cerealera SA" } })).id;
    ctx.cli2 = (await prisma.cliente.create({ data: { razonSocial: "Molino SA" } })).id;
    const propia = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
    ctx.flet = (await prisma.proveedor.create({ data: { razonSocial: "Fletes López" } })).id;
    ctx.prov = (await prisma.proveedor.create({ data: { razonSocial: "Estudio contable" } })).id;
    ctx.o = (await prisma.lugar.create({ data: { nombre: "Villaguay" } })).id;
    ctx.dst = (await prisma.lugar.create({ data: { nombre: "Rosario" } })).id;
    const viaje = (o: Record<string, unknown>) => prisma.viaje.create({ data: { clienteId: ctx.cli, origenId: ctx.o, destinoId: ctx.dst, estado: "FINALIZADO", toneladas: "30", ...o } as never });
    ctx.v1 = (await viaje({ fecha: d("2026-08-05"), camionId: ctx.c1, acopladoId: ctx.a1, choferId: ctx.ch1, importe: "1000000", comisionImporte: "100000" })).id;
    ctx.v2 = (await viaje({ fecha: d("2026-08-15"), camionId: ctx.c1, acopladoId: ctx.a1, choferId: ctx.ch1, importe: "500000", comisionImporte: "50000", clienteId: propia })).id;
    ctx.v3 = (await viaje({ fecha: d("2026-08-20"), clienteId: ctx.cli2, tipoTransporte: "CONTRATADO", transportistaId: ctx.flet, importe: "400000", fleteroImporte: "300000" })).id;
    await viaje({ fecha: d("2026-08-21"), camionId: ctx.c1, choferId: ctx.ch1, importe: "999999", estado: "CANCELADO" });
    await prisma.gastoViaje.create({ data: { viajeId: ctx.v1, tipo: "PEAJE", importe: "10000", fecha: d("2026-08-05") } });
    await prisma.gastoViaje.create({ data: { viajeId: ctx.v1, tipo: "PEAJE", importe: "99999", fecha: d("2026-08-05"), anulado: true } });
    const carga = (fecha: string, importe: string, odometro: number, viajeId?: number) => prisma.cargaCombustible.create({ data: { fecha: d(fecha), equipoId: ctx.c1, litros: "100", precioLitro: "1", importe, odometro, viajeId } });
    await carga("2026-07-30", "777777", 100000);
    await carga("2026-08-05", "200000", 100500, ctx.v1);
    await carga("2026-08-25", "100000", 101500);
    await prisma.mantenimiento.create({ data: { equipoId: ctx.c1, fecha: d("2026-08-10"), tipo: "PREVENTIVO", servicio: "Service", costoTotal: "150000" } });
    await prisma.mantenimiento.create({ data: { equipoId: ctx.a1, fecha: d("2026-08-12"), tipo: "CORRECTIVO", servicio: "Frenos", costoTotal: "40000" } });
    await prisma.gastoFlota.create({ data: { equipoId: ctx.c1, fecha: d("2026-08-01"), categoria: "SEGURO", descripcion: "Seguro", importe: "60000" } });
    await prisma.gastoFlota.create({ data: { equipoId: ctx.c2, fecha: d("2026-08-01"), categoria: "SEGURO", descripcion: "Seguro", importe: "50000" } });
  });

  it("camión: ingresos menos chofer, combustible, peajes, mantenimiento (con su acoplado) y seguros; por km y días", async () => {
    const t = await analisisTransporte(desde, hasta);
    const c1 = t.camiones.find((c) => c.equipo.id === ctx.c1)!;
    expect([c1.comp.ingresos, c1.comp.chofer, c1.comp.combustible, c1.comp.peajes, c1.comp.mantenimiento, c1.comp.segurosImpuestos].map(s)).toEqual(["1000000", "450000", "300000", "10000", "190000", "60000"]); // el viaje a Campo Fértil no es ingreso (FB-141); su costo sí
    expect([s(c1.ind.costo), s(c1.ind.margen), c1.km, s(c1.ind.costoKm), s(c1.ind.ingresoKm), c1.ind.diasTrabajando, c1.ind.productivoPorc]).toEqual(["1010000", "-10000", 1500, "673.33", "666.67", 2, 6.7]);
    const c2 = t.camiones.find((c) => c.equipo.id === ctx.c2)!;
    expect([s(c2.ind.costo), s(c2.ind.margen), c2.viajes]).toEqual(["50000", "-50000", 0]);
    expect(t.sinAsignar.sueldos.map((x) => [x.chofer, s(x.importe)])).toEqual([["2 - Gómez, Ana", "90000"]]);
  });

  it("viajes con costo completo: directos + sueldo + costos de flota repartidos por facturación; agrupado por cliente y circuito", async () => {
    const t = await analisisTransporte(desde, hasta);
    const v = (id: number) => t.viajes.find((x) => x.v.id === id)!;
    expect([s(v(ctx.v1).r.costoTotal), s(v(ctx.v1).sueldo), s(v(ctx.v1).flota), s(v(ctx.v1).margen)]).toEqual(["310000", "150000", "233333.33", "306666.67"]);
    expect([s(v(ctx.v2).flota), s(v(ctx.v2).margen), s(v(ctx.v3).margen)]).toEqual(["116666.67", "183333.33", "100000"]);
    // La suma de los costos de los viajes del camión es exactamente su costo total
    expect(s(v(ctx.v1).costo.add(v(ctx.v2).costo))).toBe("1010000");
    expect(t.clientes.map((c) => [c.nombre, c.viajes, s(c.margen)])).toEqual([["Cerealera SA", 1, "306666.67"], ["Campo Fértil", 1, "183333.33"], ["Molino SA", 1, "100000"]]);
    expect(t.circuitos.map((c) => [c.nombre, c.viajes])).toEqual([["Villaguay → Rosario", 3]]);
    expect(t.choferes.map((c) => [c.nombre, s(c.costo)])).toEqual([["1 - Pérez, Juan", "1010000"]]);
    expect(t.fleteros.map((c) => [c.nombre, s(c.costoDirecto)])).toEqual([["Fletes López", "300000"]]);
  });

  it("estado de resultados sin duplicar: fletes de cosecha propia internos, estructura por centro de costo", async () => {
    const f = await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "1", numero: "10", fecha: "2026-08-10", vencimiento: "", proveedorId: String(ctx.prov), ordenCompraId: "", concepto: "Honorarios", centroCosto: "ADMINISTRACION", neto: "80000", iva: "16800", otrosImpuestos: "", comprobanteAsociadoId: "", esGasto: "1" }, actor);
    if (!f.ok) throw new Error(JSON.stringify(f.errores));
    await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "1", numero: "11", fecha: "2026-08-10", vencimiento: "", proveedorId: String(ctx.prov), ordenCompraId: "", concepto: "Repuestos (ya en stock)", centroCosto: "", neto: "999999", iva: "0", otrosImpuestos: "", comprobanteAsociadoId: "" }, actor);
    const caja = await prisma.cuentaTesoreria.create({ data: { nombre: "Banco", tipo: "BANCO" } });
    await registrarMovimientoDirecto({ fecha: "2026-08-11", cuentaId: String(caja.id), tipo: "GASTO", categoria: "COMISION_BANCARIA", importe: "5000", descripcion: "Comisiones" }, actor);
    const r = await estadoResultados(desde, hasta);
    const [tr, agro, est] = r.secciones;
    expect([s(tr.ingresos[0].importe), s(r.internos)]).toEqual(["1400000", "500000"]);
    expect(tr.costos.map((c) => s(c.importe))).toEqual(["1060000", "300000", "90000"]);
    expect([s(tr.resultado), s(agro.resultado)]).toEqual(["-50000", "0"]);
    expect(est.costos.map((c) => [c.nombre, s(c.importe)])).toEqual([["Administración", "80000"], ["Sin centro de costo", "5000"]]);
    expect([s(r.ingresos), s(r.costos), s(r.resultado)]).toEqual(["1400000", "1535000", "-135000"]);
  });

  it("una factura con orden de compra no puede marcarse como gasto (ya está en stock)", async () => {
    const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
    const oc = await prisma.ordenCompra.create({ data: { fecha: d("2026-08-01"), estado: "RECIBIDA", proveedorId: ctx.prov, depositoId: dep.id, subtotal: "100", iva: "21", total: "121" } });
    const r = await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "1", numero: "12", fecha: "2026-08-10", vencimiento: "", proveedorId: String(ctx.prov), ordenCompraId: String(oc.id), concepto: "", centroCosto: "FLOTA", neto: "100", iva: "21", otrosImpuestos: "", comprobanteAsociadoId: "", esGasto: "1" }, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errores)).toContain("esGasto");
  });

  it("maquinaria propia: costo de la máquina en la campaña por ha trabajada (sin el combustible ya cargado a labores)", async () => {
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tipoM = await prisma.tipoEquipo.findFirstOrThrow({ where: { categoria: "OTRO" } });
    const maq = await prisma.equipo.create({ data: { categoria: "OTRO", tipoId: tipoM.id, interno: "T-01", estadoId: disp.id } });
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", fechaInicio: d("2026-08-01"), fechaFin: d("2026-08-31") } });
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "100" } });
    const lote = await prisma.lote.create({ data: { nombre: "L1", campoId: campo.id, superficie: "100" } });
    const tipoL = await prisma.tipoLabor.findFirstOrThrow();
    const lab = await prisma.labor.create({ data: { fecha: d("2026-08-10"), campaniaId: camp.id, loteId: lote.id, tipoLaborId: tipoL.id, equipoId: maq.id, hectareas: "80" } });
    await prisma.labor.create({ data: { fecha: d("2026-08-11"), campaniaId: camp.id, loteId: lote.id, tipoLaborId: tipoL.id, equipoId: maq.id, hectareas: "20" } });
    await prisma.mantenimiento.create({ data: { equipoId: maq.id, fecha: d("2026-08-15"), tipo: "PREVENTIVO", servicio: "Service", costoTotal: "300000" } });
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-10"), equipoId: maq.id, litros: "100", precioLitro: "1", importe: "80000", laborId: lab.id } });
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-12"), equipoId: maq.id, litros: "100", precioLitro: "1", importe: "20000" } });
    expect((await costoMaquinaPorHa(maq.id, camp.id)).toString()).toBe("3200"); // (300.000 + 20.000) / 100 ha
  });
});
