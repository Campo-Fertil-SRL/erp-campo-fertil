import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { crearGastosRepartidos, dividir, sumarMeses } from "@/lib/flota/gastosRepartidos";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const disp = await prisma.estadoEquipo.findFirstOrThrow({ where: { nombre: "Disponible" } });
  for (const k of ["c1", "c2", "c3"]) ctx[k] = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: k, estadoId: disp.id } })).id;
});
const base = { fecha: "2026-01-31", categoria: "SEGURO", descripcion: "Seguro flota", reparto: "IGUALES" as const, meses: 1 };

describe("FB-143: gastos de flota repartidos", () => {
  it("divide con centavos exactos y corre los meses sin pasarse del último día", () => {
    expect(dividir(new Decimal(100), 3).map(String)).toEqual(["33.33", "33.33", "33.34"]);
    expect([sumarMeses("2026-01-31", 1), sumarMeses("2026-01-31", 2)].map((d) => d.toISOString().slice(0, 10))).toEqual(["2026-02-28", "2026-03-31"]);
  });

  it("entre vehículos en partes iguales y en meses: un gasto por vehículo y mes, total exacto", async () => {
    const r = await crearGastosRepartidos({ ...base, importe: "1000", equipos: [{ equipoId: ctx.c1 }, { equipoId: ctx.c2 }, { equipoId: ctx.c3 }], meses: 2 }, actor);
    expect(r.ok && r.ids.length).toBe(6);
    const g = await prisma.gastoFlota.findMany({ orderBy: [{ equipoId: "asc" }, { fecha: "asc" }] });
    expect(g.reduce((a, x) => a.add(x.importe.toString()), new Decimal(0)).toString()).toBe("1000");
    expect(g.filter((x) => x.equipoId === ctx.c1).map((x) => [x.fecha.toISOString().slice(0, 10), x.importe.toString(), x.descripcion])).toEqual([["2026-01-31", "166.66", "Seguro flota (cuota 1/2)"], ["2026-02-28", "166.67", "Seguro flota (cuota 2/2)"]]);
    expect(g[0].observaciones).toMatch(/repartido entre 3 vehículos, 2 meses/);
  });

  it("con el monto de cada uno: la suma tiene que dar el total; un solo vehículo y un mes es el gasto de siempre", async () => {
    const mal = await crearGastosRepartidos({ ...base, importe: "1000", reparto: "MONTOS", equipos: [{ equipoId: ctx.c1, importe: "600" }, { equipoId: ctx.c2, importe: "300" }] }, actor);
    expect(mal).toMatchObject({ ok: false, errores: { equipos: expect.stringMatching(/suma/) } });
    expect(await prisma.gastoFlota.count()).toBe(0);
    const ok = await crearGastosRepartidos({ ...base, importe: "1000", reparto: "MONTOS", equipos: [{ equipoId: ctx.c1, importe: "700" }, { equipoId: ctx.c2, importe: "300" }] }, actor);
    expect(ok.ok).toBe(true);
    const uno = await crearGastosRepartidos({ ...base, importe: "50", equipos: [{ equipoId: ctx.c3 }] }, actor);
    const g = await prisma.gastoFlota.findUniqueOrThrow({ where: { id: (uno as { ids: number[] }).ids[0] } });
    expect([g.descripcion, g.importe.toString(), g.observaciones]).toEqual(["Seguro flota", "50", null]);
  });
});

describe("FB-147: repartir según el uso del mes", () => {
  it("en proporción a los km del mes; sin km, a los viajes; sin nada, error", async () => {
    const mes = new Date("2026-03-01T00:00:00Z");
    await prisma.kmMensualEquipo.createMany({ data: [{ equipoId: ctx.c1, mes, km: 3000 }, { equipoId: ctx.c2, mes, km: 1000 }] });
    const r = await crearGastosRepartidos({ ...base, fecha: "2026-03-10", importe: "1000", reparto: "USO", equipos: [{ equipoId: ctx.c1 }, { equipoId: ctx.c2 }, { equipoId: ctx.c3 }] }, actor);
    expect(r.ok && r.ids.length).toBe(2); // el que no anduvo (0 km) no lleva parte
    const g = await prisma.gastoFlota.findMany({ orderBy: { equipoId: "asc" } });
    expect(g.map((x) => [x.equipoId, x.importe.toString()])).toEqual([[ctx.c1, "750"], [ctx.c2, "250"]]);
    expect(g[0].observaciones).toMatch(/según los km de 03\/2026 \(estimado\)/);
    const cli = (await prisma.cliente.create({ data: { razonSocial: "X" } })).id;
    const l = (await prisma.lugar.create({ data: { nombre: "L" } })).id;
    for (const c of [ctx.c1, ctx.c3, ctx.c3]) await prisma.viaje.create({ data: { fecha: new Date("2026-04-05T00:00:00Z"), clienteId: cli, origenId: l, destinoId: l, camionId: c } });
    await crearGastosRepartidos({ ...base, fecha: "2026-04-10", importe: "900", reparto: "USO", equipos: [{ equipoId: ctx.c1 }, { equipoId: ctx.c3 }] }, actor);
    expect((await prisma.gastoFlota.findMany({ where: { fecha: new Date("2026-04-10T00:00:00Z") }, orderBy: { equipoId: "asc" } })).map((x) => x.importe.toString())).toEqual(["300", "600"]);
    expect(await crearGastosRepartidos({ ...base, fecha: "2026-06-10", importe: "900", reparto: "USO", equipos: [{ equipoId: ctx.c1 }, { equipoId: ctx.c3 }] }, actor)).toMatchObject({ ok: false, errores: { equipos: expect.stringMatching(/No hay km ni viajes/) } });
  });
});

describe("FB-149: repetir el mismo importe cada mes", () => {
  it("cada mes lleva el importe completo desde la fecha", async () => {
    const r = await crearGastosRepartidos({ ...base, fecha: "2026-11-01", categoria: "RASTREO", descripcion: "Rastreo", importe: "35000", meses: 3, modoMeses: "REPETIR", equipos: [{ equipoId: ctx.c1 }] }, actor);
    expect(r.ok && r.ids.length).toBe(3);
    const g = await prisma.gastoFlota.findMany({ orderBy: { fecha: "asc" } });
    expect(g.map((x) => [x.fecha.toISOString().slice(0, 10), x.importe.toString(), x.descripcion])).toEqual([["2026-11-01", "35000", "Rastreo (mes 1/3)"], ["2026-12-01", "35000", "Rastreo (mes 2/3)"], ["2027-01-01", "35000", "Rastreo (mes 3/3)"]]);
    expect(g[0].observaciones).toMatch(/por mes repetido 3 meses desde 01\/11\/2026/);
  });
});

describe("FB-145: estados que se cambian a mano en tractores y acoplados", async () => {
  const { estadosManualesPermitidos } = await import("@/lib/flota/estados");
  const est = ["Disponible", "En viaje", "Parado", "Mantenimiento", "Fuera de servicio"].map((nombre) => ({ nombre }));
  it("solo taller y fuera de servicio; Disponible solo para volver de ahí", () => {
    expect(estadosManualesPermitidos(est, "Disponible").map((e) => e.nombre)).toEqual(["Mantenimiento", "Fuera de servicio"]);
    expect(estadosManualesPermitidos(est, "Mantenimiento").map((e) => e.nombre)).toEqual(["Disponible", "Mantenimiento", "Fuera de servicio"]);
  });
});

describe("FB-150: categorías de gastos de flota", async () => {
  const { crearCategoriaGasto, lineasPorCategoria } = await import("@/lib/flota/categoriasGasto");
  const { resultadoCamiones } = await import("@/lib/costos/resultadoCamiones");
  it("Peaje viene creada y suma en Peajes; una categoría nueva va a la línea elegida", async () => {
    expect((await lineasPorCategoria()).get("PEAJE")).toBe("peajes");
    const r = await crearCategoriaGasto("Peaje ruta 14", "peajes", actor);
    expect(r.ok && r.categoria.codigo).toBe("PEAJE_RUTA_14");
    expect((await crearCategoriaGasto("peaje ruta 14", "otros", actor)).ok).toBe(true); // mismo nombre: la devuelve, no duplica
    expect(await prisma.categoriaGastoFlota.count({ where: { nombre: { startsWith: "Peaje ruta" } } })).toBe(1);
    await crearGastosRepartidos({ ...base, fecha: "2026-05-10", categoria: "PEAJE", descripcion: "Telepeaje", importe: "12000", equipos: [{ equipoId: ctx.c1 }] }, actor);
    await crearGastosRepartidos({ ...base, fecha: "2026-05-11", categoria: "PEAJE_RUTA_14", descripcion: "Ruta 14", importe: "3000", equipos: [{ equipoId: ctx.c1 }] }, actor);
    const g = await prisma.gastoFlota.findFirstOrThrow({ where: { categoria: "PEAJE" } });
    expect(g.categoriaId).not.toBeNull();
    const res = await resultadoCamiones("2026-05", "2026-05", ctx.c1);
    expect(res.total.lineas.peajes.toString()).toBe("15000");
    expect(await crearGastosRepartidos({ ...base, categoria: "NO_EXISTE", importe: "10", equipos: [{ equipoId: ctx.c1 }] }, actor)).toMatchObject({ ok: false, errores: { categoria: expect.any(String) } });
    await prisma.categoriaGastoFlota.deleteMany({ where: { codigo: "PEAJE_RUTA_14" } }).catch(() => undefined);
  });
});

describe("FB-155: service y cubiertas estimados por km", async () => {
  const { resultadoCamiones, detalleLinea } = await import("@/lib/costos/resultadoCamiones");
  it("km del mes × $/km desde el mes cargado; 0 deja de usarlo", async () => {
    const m = (s: string) => new Date(`${s}-01T00:00:00Z`);
    await prisma.kmMensualEquipo.createMany({ data: [{ equipoId: ctx.c1, mes: m("2026-07"), km: 1000 }, { equipoId: ctx.c1, mes: m("2026-08"), km: 2000 }, { equipoId: ctx.c1, mes: m("2026-09"), km: 3000 }] });
    await prisma.costoKmEstimado.createMany({ data: [{ tipo: "SERVICE", desde: m("2026-08"), valor: "10" }, { tipo: "CUBIERTAS", desde: m("2026-08"), valor: "5" }, { tipo: "SERVICE", desde: m("2026-09"), valor: "0" }] });
    const r = await resultadoCamiones("2026-07", "2026-09", ctx.c1);
    expect(r.meses.map((x) => [x.mes, x.lineas.mantenimiento.toString(), x.lineas.cubiertas.toString()])).toEqual([["2026-07", "0", "0"], ["2026-08", "20000", "10000"], ["2026-09", "0", "15000"]]);
    const det = await detalleLinea("2026-08", "2026-08", "cubiertas", ctx.c1);
    expect(det.map((d) => d.concepto)).toEqual(["Cubiertas estimado: 2.000 km × $ 5/km"]);
  });
});
