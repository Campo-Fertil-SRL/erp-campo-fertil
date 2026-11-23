// FB-274: gasto agrícola en dólares: se pasa a pesos con la cotización (cargada o el dólar divisa del día) y se reparte.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { crearGasto } from "@/lib/agro/gastos";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });

describe("FB-274: gasto agrícola en pesos o dólares", () => {
  it("en dólares usa la cotización cargada o la del día; en pesos queda igual que antes", async () => {
    const u = await adminId();
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } });
    const camp = await prisma.campania.create({ data: { nombre: "Colza 2026/2027", ciclo: "2026/2027", cultivoId: colza.id } });
    const a = await prisma.campo.create({ data: { nombre: "Neumann" } });
    const l1 = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "70" } });
    const l2 = await prisma.lote.create({ data: { campoId: a.id, nombre: "2", superficie: "30" } });
    await prisma.siembra.create({ data: { nombre: "s1", campaniaId: camp.id, loteId: l1.id, cultivoId: colza.id, superficieSembrada: "70" } });
    await prisma.siembra.create({ data: { nombre: "s2", campaniaId: camp.id, loteId: l2.id, cultivoId: colza.id, superficieSembrada: "30" } });
    const cat = await prisma.categoriaGasto.upsert({ where: { nombre: "Semillas FB-274" }, update: {}, create: { nombre: "Semillas FB-274" } });
    const base = { fecha: "2026-10-30", campaniaId: String(camp.id), categoriaId: String(cat.id), descripcion: "SEMILLA", clase: "DIRECTO", metodo: "HECTAREAS" };
    // Sin dólar divisa: no deja
    expect(await crearGasto({ ...base, importe: "23.200", moneda: "USD" }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/dólar divisa/) });
    await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: new Date("2026-10-29T00:00:00Z"), valor: "1500", fuente: "MANUAL" } });
    // US$ 23.200 × 1.500 (la del 29/10, último anterior) = $ 34.800.000, repartido 70 / 30
    const r = await crearGasto({ ...base, importe: "23.200", moneda: "USD" }, u);
    const g = await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r as { id: number }).id }, include: { distribucion: { orderBy: { importe: "desc" } } } });
    expect([String(g.importe), g.moneda, String(g.importeOriginal), String(g.cotizacion), String(g.importeUsd)]).toEqual(["34800000", "USD", "23200", "1500", "23200"]);
    expect(g.distribucion.map((x) => String(x.importe))).toEqual(["24360000", "10440000"]);
    // Con cotización cargada a mano
    const r2 = await crearGasto({ ...base, importe: "100", moneda: "USD", cotizacion: "1.450" }, u);
    expect(String((await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r2 as { id: number }).id } })).importe)).toBe("145000");
    // En pesos: el importe no cambia
    const r3 = await crearGasto({ ...base, importe: "23.200" }, u);
    expect(await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r3 as { id: number }).id } })).toMatchObject({ moneda: "ARS" });
    expect(String((await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r3 as { id: number }).id } })).importe)).toBe("23200");
  });
});

describe("FB-275: gasto agrícola por ciclo y uno o varios cultivos", () => {
  it("reparte entre los cultivos tildados del ciclo y sugiere la razón social de los campos", async () => {
    const { razonSocialSugerida } = await import("@/lib/agro/gastos");
    const u = await adminId();
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } });
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const cC = await prisma.campania.create({ data: { nombre: "Colza 2026/2027", ciclo: "2026/2027", cultivoId: colza.id } });
    const cS = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const rs = await prisma.razonSocial.upsert({ where: { nombre: "Agro Neumann SA" }, update: { activo: true }, create: { nombre: "Agro Neumann SA" } as never });
    const a = await prisma.campo.create({ data: { nombre: "Neumann" } });
    await prisma.contratoArrendamiento.create({ data: { campoId: a.id, forma: "MONTO_HA", moneda: "ARS", valorHa: "100", razonSocialId: rs.id, uso: "AGRICOLA" } });
    const l1 = await prisma.lote.create({ data: { campoId: a.id, nombre: "1" } }), l2 = await prisma.lote.create({ data: { campoId: a.id, nombre: "2" } });
    await prisma.siembra.create({ data: { nombre: "c", campaniaId: cC.id, loteId: l1.id, cultivoId: colza.id, superficieSembrada: "60" } });
    await prisma.siembra.create({ data: { nombre: "s", campaniaId: cS.id, loteId: l2.id, cultivoId: soja.id, superficieSembrada: "40" } });
    const cat = await prisma.categoriaGasto.upsert({ where: { nombre: "Otros FB-275" }, update: {}, create: { nombre: "Otros FB-275" } });
    const base = { fecha: "2026-10-30", ciclo: "2026/2027", categoriaId: String(cat.id), descripcion: "Gasto", clase: "INDIRECTO", metodo: "HECTAREAS", importe: "1000000" };
    // Los dos cultivos: 60 / 40, sin campaña única (queda el ciclo)
    const r = await crearGasto({ ...base, cultivoIds: [String(colza.id), String(soja.id)] }, u);
    const g = await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r as { id: number }).id }, include: { distribucion: { orderBy: { importe: "desc" } } } });
    expect([g.ciclo, g.campaniaId, g.distribucion.map((x) => String(x.importe))]).toEqual(["2026/2027", null, ["600000", "400000"]]);
    // Solo colza: todo a colza y la campaña es la de colza
    const r2 = await crearGasto({ ...base, cultivoIds: [String(colza.id)] }, u);
    const g2 = await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: (r2 as { id: number }).id }, include: { distribucion: true } });
    expect([g2.campaniaId, g2.distribucion.length]).toEqual([cC.id, 1]);
    // Razón social sugerida: la del contrato agrícola del campo
    expect(await razonSocialSugerida({ ciclo: "2026/2027", cultivoIds: [colza.id] }, null)).toBe(rs.id);
  });
});
