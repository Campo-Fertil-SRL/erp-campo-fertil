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

describe("FB-145: estados que se cambian a mano en tractores y acoplados", async () => {
  const { estadosManualesPermitidos } = await import("@/lib/flota/estados");
  const est = ["Disponible", "En viaje", "Parado", "Mantenimiento", "Fuera de servicio"].map((nombre) => ({ nombre }));
  it("solo taller y fuera de servicio; Disponible solo para volver de ahí", () => {
    expect(estadosManualesPermitidos(est, "Disponible").map((e) => e.nombre)).toEqual(["Mantenimiento", "Fuera de servicio"]);
    expect(estadosManualesPermitidos(est, "Mantenimiento").map((e) => e.nombre)).toEqual(["Disponible", "Mantenimiento", "Fuera de servicio"]);
  });
});
