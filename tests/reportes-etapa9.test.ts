import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { variacion } from "@/lib/tablero";
import { obtenerAlertas } from "@/lib/alertas";
import { REPORTES, faltantes, filtrosDe, reportePorId, type Filtros } from "@/lib/reportes/catalogo";
import { reporteACsv, reporteAPdf, textoCelda } from "@/lib/reportes/salida";
import { limpiar } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("tablero y formato de reportes", () => {
  it("variación contra el período anterior", () => {
    expect([variacion(110, 100), variacion(90, 100), variacion(5, 0), variacion(-50, -100)]).toEqual([10, -10, null, 50]);
  });
  it("filtros desde la URL y filtros obligatorios", () => {
    const f = filtrosDe({ cliente: "3", camion: "abc", viaje: "-2", campania: "7" }, { desde: d("2026-08-01"), hasta: d("2026-08-31") });
    expect([f.cliente, f.camion, f.viaje, f.campania]).toEqual([3, undefined, undefined, 7]);
    expect(faltantes(reportePorId("cuenta-corriente-cliente")!, f)).toEqual([]);
    expect(faltantes(reportePorId("cuenta-corriente-proveedor")!, f)).toEqual(["proveedor"]);
    expect(reportePorId("no-existe")).toBeNull();
  });
  it("texto de celdas y CSV con coma decimal, fechas ISO y fila de totales", () => {
    expect([textoCelda(null, { titulo: "x" }), textoCelda(12.5, { titulo: "x", tipo: "porcentaje" }), textoCelda(d("2026-08-05"), { titulo: "f", tipo: "fecha" })]).toEqual(["—", "12,5 %", "5/8/2026"]);
    const csv = reporteACsv({ columnas: [{ titulo: "Fecha", tipo: "fecha" }, { titulo: "Importe", tipo: "pesos" }], filas: [[d("2026-08-05"), 1234.5]], totales: ["Total (1)", 1234.5] });
    expect(csv.replace("﻿", "").split("\r\n")).toEqual(["Fecha;Importe", "2026-08-05;1234,5", "Total (1);1234,5"]);
  });
  it("PDF apaisado con varias páginas cuando hay muchas filas", async () => {
    const filas = Array.from({ length: 120 }, (_, i) => [`Fila ${i + 1} → destino`, i * 1000.5, d("2026-08-01")]);
    const pdf = await reporteAPdf("Prueba", "Del 1/8 al 31/8", { columnas: [{ titulo: "Nombre" }, { titulo: "Importe", tipo: "pesos" }, { titulo: "Fecha", tipo: "fecha" }], filas, totales: ["Total", 1, null], notas: ["Nota"] });
    const txt = pdf.toString("latin1");
    expect(txt.startsWith("%PDF")).toBe(true);
    expect((txt.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });
});

describe("reportes con datos", () => {
  const ctx = {} as Record<string, number>;
  const periodo = { desde: d("2026-08-01"), hasta: d("2026-08-31") };

  beforeEach(async () => {
    await limpiar();
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tipoC = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    ctx.c1 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-01", patente: "AB111CD", estadoId: disp.id } })).id;
    ctx.c2 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-02", patente: "AB222CD", estadoId: disp.id } })).id;
    ctx.ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Cerealera SA" } })).id;
    ctx.cli2 = (await prisma.cliente.create({ data: { razonSocial: "Molino SA" } })).id;
    ctx.prov = (await prisma.proveedor.create({ data: { razonSocial: "YPF Villaguay" } })).id;
    const o = (await prisma.lugar.create({ data: { nombre: "Villaguay" } })).id, ds = (await prisma.lugar.create({ data: { nombre: "Rosario" } })).id;
    const viaje = (x: Record<string, unknown>) => prisma.viaje.create({ data: { origenId: o, destinoId: ds, estado: "FINALIZADO", toneladas: "30", camionId: ctx.c1, choferId: ctx.ch, ...x } as never });
    await viaje({ fecha: d("2026-08-05"), clienteId: ctx.cli, importe: "1000000", comisionImporte: "100000" });
    await viaje({ fecha: d("2026-08-10"), clienteId: ctx.cli2, importe: "400000", comisionImporte: "40000", camionId: ctx.c2 });
    await viaje({ fecha: d("2026-09-02"), clienteId: ctx.cli, importe: "999" }); // fuera del período
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-06"), equipoId: ctx.c1, choferId: ctx.ch, proveedorId: ctx.prov, litros: "300", precioLitro: "1000", importe: "300000", odometro: 100500 } });
    const dep = await prisma.deposito.upsert({ where: { nombre: "Depósito prueba" }, update: {}, create: { nombre: "Depósito prueba" } });
    const art = await prisma.articulo.create({ data: { nombre: "Aceite 15W40", tipo: "REPUESTO", unidad: "L", stockMinimo: "10" } });
    await prisma.stockArticulo.create({ data: { articuloId: art.id, depositoId: dep.id, cantidad: "20", costoPromedio: "5000.5" } });
  });

  it("viajes: filtra por período y cliente, con totales", async () => {
    const r = await reportePorId("viajes")!.generar({ ...periodo });
    expect(r.filas).toHaveLength(2);
    expect(r.totales?.[11]).toBe(1400000);
    const soloCli = await reportePorId("viajes")!.generar({ ...periodo, cliente: ctx.cli });
    expect(soloCli.filas.map((f) => f[3])).toEqual(["Cerealera SA"]);
    expect(soloCli.filas[0][7]).toBe("AB111CD");
  });

  it("rentabilidad por cliente y por camión usan el mismo motor que la pantalla", async () => {
    const cl = await reportePorId("rentabilidad-clientes")!.generar({ ...periodo, cliente: ctx.cli2 });
    expect(cl.filas.map((f) => [f[0], f[1], f[3]])).toEqual([["Molino SA", 1, 400000]]);
    const cam = await reportePorId("rentabilidad-camiones")!.generar({ ...periodo, camion: ctx.c1 });
    expect(cam.filas).toHaveLength(1);
    expect(cam.filas[0].slice(0, 6)).toEqual(["AB111CD\nSin chofer asignado", 1, 0, 1000000, 100000, 300000]);
  });

  it("combustible y stock valorizado", async () => {
    const c = await reportePorId("combustible")!.generar({ ...periodo, chofer: ctx.ch });
    expect(c.filas.map((f) => [f[1], f[4], f[6]])).toEqual([["AB111CD", 300, 300000]]);
    const s = await reportePorId("stock-valorizado")!.generar({ ...periodo });
    expect(s.filas.map((f) => [f[0], f[3], f[6]])).toEqual([["Aceite 15W40", 20, 100010]]);
  });

  it("comparativo mensual: un mes por fila (máximo 24)", async () => {
    const r = await reportePorId("comparativo-mensual")!.generar({ desde: d("2026-07-15"), hasta: d("2026-09-10") });
    expect(r.filas.map((f) => f[0])).toEqual(["jul 2026", "ago 2026", "sep 2026"]);
    expect(r.filas[1][1]).toBe(1400000);
  });

  it("todos los reportes se generan sin error (también sin datos) y exportan", async () => {
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027" } });
    const f: Filtros = { ...periodo, campania: camp.id, cliente: ctx.cli, proveedor: ctx.prov };
    for (const r of REPORTES) {
      const res = await r.generar(f);
      expect(res.columnas.length, r.id).toBeGreaterThan(0);
      for (const fila of res.filas) expect(fila.length, r.id).toBe(res.columnas.length);
      if (res.totales) expect(res.totales.length, r.id).toBe(res.columnas.length);
      expect(reporteACsv(res).length).toBeGreaterThan(0);
    }
    expect(new Set(REPORTES.map((r) => r.id)).size).toBe(REPORTES.length);
  });
});

describe("alertas", () => {
  beforeEach(limpiar);
  it("solo muestra las categorías permitidas", async () => {
    const art = await prisma.articulo.create({ data: { nombre: "Filtro", tipo: "REPUESTO", unidad: "UNIDAD", stockMinimo: "5" } });
    const dep = await prisma.deposito.upsert({ where: { nombre: "Depósito prueba" }, update: {}, create: { nombre: "Depósito prueba" } });
    await prisma.stockArticulo.create({ data: { articuloId: art.id, depositoId: dep.id, cantidad: "1", costoPromedio: "10" } });
    const conStock = await obtenerAlertas({ permisos: ["stock.ver", "compras.ver"] });
    expect(conStock.some((a) => a.categoria === "STOCK" && a.texto.includes("Filtro"))).toBe(true);
    const sinPermisos = await obtenerAlertas({ permisos: [] });
    expect(sinPermisos).toEqual([]);
  });
});
