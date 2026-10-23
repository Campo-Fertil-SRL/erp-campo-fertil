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
