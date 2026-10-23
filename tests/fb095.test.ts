import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { consumosPorEquipo, consumoPorKmMensual } from "@/lib/flota/consultas";
import { limpiar } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
beforeEach(async () => { await limpiar(); });

describe("FB-095: consumo por equipo con los km por mes (sin odómetro)", () => {
  it("usa los meses con km y cargas; alerta el mes que se pasa del promedio", () => {
    const cargas = [
      { fecha: d("2026-07-05"), litros: "3000", importe: "3000000" },
      { fecha: d("2026-08-05"), litros: "2000", importe: "2000000" }, { fecha: d("2026-08-20"), litros: "1000", importe: "1000000" },
      { fecha: d("2026-09-05"), litros: "5000", importe: "5000000" }, // septiembre sin km: no entra
    ];
    const r = consumoPorKmMensual(cargas, [{ mes: d("2026-07-01"), km: 10000 }, { mes: d("2026-08-01"), km: 15000 }, { mes: d("2026-10-01"), km: 9000 }], 15);
    expect([r.resumen?.km, r.resumen?.litros.toString(), r.resumen?.kmPorLitro.toString(), r.resumen?.litrosCada100.toString(), r.resumen?.costoKm.toString(), r.resumen?.meses]).toEqual([25000, "6000", "4.17", "24", "240", 2]);
    expect(r.anormales.map((a) => [a.mes, a.litrosCada100.toString(), a.desvioPorc.toString()])).toEqual([["2026-07", "30", "25"]]);
  });

  it("la tabla de consumo lo toma si el equipo no tiene odómetro en las cargas", async () => {
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const e = await prisma.equipo.create({ data: { interno: "C-001", patente: "AA123BB", tipoId: tipo.id, categoria: "CAMION", estadoId: est.id } as never });
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-10"), equipoId: e.id, litros: "3500", precioLitro: "1000", importe: "3500000", tanqueLleno: false } });
    expect((await consumosPorEquipo())[0].resumen).toBeNull();
    await prisma.kmMensualEquipo.create({ data: { equipoId: e.id, mes: d("2026-08-01"), km: 10000 } });
    const c = (await consumosPorEquipo())[0];
    expect([c.origen, c.resumen?.km, c.resumen?.kmPorLitro.toString(), c.resumen?.litrosCada100.toString(), c.resumen?.costoKm.toString()]).toEqual(["km_mes", 10000, "2.86", "35", "350"]);
  });
});

describe("FB-096: filtros del cuadro de consumo", () => {
  it("filtra por período y por equipo", async () => {
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const e1 = await prisma.equipo.create({ data: { interno: "C-001", patente: "ZZ111ZZ", tipoId: tipo.id, categoria: "CAMION", estadoId: est.id } as never });
    const e2 = await prisma.equipo.create({ data: { interno: "C-002", patente: "AA222AA", tipoId: tipo.id, categoria: "CAMION", estadoId: est.id } as never });
    for (const [e, f, l] of [[e1, "2026-07-10", "3000"], [e1, "2026-08-10", "2000"], [e2, "2026-08-15", "1000"]] as const)
      await prisma.cargaCombustible.create({ data: { fecha: d(f), equipoId: e.id, litros: l, precioLitro: "1000", importe: String(Number(l) * 1000), tanqueLleno: false } });
    for (const [e, m, km] of [[e1, "2026-07-01", 10000], [e1, "2026-08-01", 10000], [e2, "2026-08-01", 5000]] as const)
      await prisma.kmMensualEquipo.create({ data: { equipoId: e.id, mes: d(m), km } });
    // Sin filtro: ordenado por dominio
    expect((await consumosPorEquipo()).map((c) => c.equipo.patente)).toEqual(["AA222AA", "ZZ111ZZ"]);
    // Agosto: e1 solo con agosto
    const ago = await consumosPorEquipo({ desde: d("2026-08-01"), hasta: d("2026-08-31") });
    const c1 = ago.find((c) => c.equipo.id === e1.id)!;
    expect([c1.cargas, c1.litros.toString(), c1.resumen?.km, c1.resumen?.litrosCada100.toString()]).toEqual([1, "2000", 10000, "20"]);
    // Por equipo
    expect((await consumosPorEquipo({ equipoId: e2.id })).map((c) => c.equipo.patente)).toEqual(["AA222AA"]);
    // Período sin cargas de un equipo: no aparece
    expect((await consumosPorEquipo({ desde: d("2026-07-01"), hasta: d("2026-07-31") })).map((c) => c.equipo.patente)).toEqual(["ZZ111ZZ"]);
  });
});
