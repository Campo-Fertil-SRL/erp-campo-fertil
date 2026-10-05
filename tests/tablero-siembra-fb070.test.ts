import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cicloDe, tableroSiembra } from "@/lib/agro/tableroSiembra";
import { limpiar } from "./helpers";

describe("FB-070: tablero de siembra", () => {
  beforeEach(async () => {
    await limpiar();
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const maiz = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Maíz" } });
    const cSoja = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const cMaiz = await prisma.campania.create({ data: { nombre: "Maíz 2026/2027", ciclo: "2026/2027", cultivoId: maiz.id } });
    const vieja = await prisma.campania.create({ data: { nombre: "2025/2026" } });
    const a = await prisma.campo.create({ data: { nombre: "La Esperanza" } });
    const b = await prisma.campo.create({ data: { nombre: "El Ombú" } });
    const [a1, a2, b1] = [await prisma.lote.create({ data: { campoId: a.id, nombre: "1" } }), await prisma.lote.create({ data: { campoId: a.id, nombre: "2" } }), await prisma.lote.create({ data: { campoId: b.id, nombre: "1" } })];
    const s = (campaniaId: number, loteId: number, cultivoId: number, ha: string, activo = true) => prisma.siembra.create({ data: { nombre: `x${loteId}${cultivoId}${campaniaId}`, campaniaId, loteId, cultivoId, superficieSembrada: ha, activo, estado: "SEMBRADA" } });
    await s(cSoja.id, a1.id, soja.id, "300");
    await s(cSoja.id, b1.id, soja.id, "100");
    await s(cMaiz.id, a2.id, maiz.id, "100");
    await s(vieja.id, a1.id, maiz.id, "999"); // otra campaña: no cuenta
    await s(cMaiz.id, b1.id, maiz.id, "50", false); // dada de baja: no cuenta
  });

  it("ciclo de la campaña: el campo ciclo o el «aaaa/aaaa» del nombre", () => {
    expect(cicloDe({ ciclo: null, nombre: "Trigo 2025/2026" })).toBe("2025/2026");
    expect(cicloDe({ ciclo: "2026/2027", nombre: "x" })).toBe("2026/2027");
  });

  it("composición por cultivo (ha y %) y, de cada cultivo, sus campos y lotes", async () => {
    const t = await tableroSiembra("2026/2027");
    expect(t.ciclos).toEqual(["2026/2027", "2025/2026"]);
    expect(t).toMatchObject({ ciclo: "2026/2027", totalHa: 500, cantidadCampos: 2, cantidadLotes: 3 });
    expect(t.cultivos.map((c) => [c.cultivo, c.ha, c.pct])).toEqual([["Soja", 400, 80], ["Maíz", 100, 20]]);
    const soja = t.cultivos[0];
    expect(soja.campos.map((k) => [k.campo, k.ha, k.pctDelCultivo, k.lotes.map((l) => l.lote)])).toEqual([["La Esperanza", 300, 75, ["1"]], ["El Ombú", 100, 25, ["1"]]]);
    const vieja = await tableroSiembra("2025/2026");
    expect(vieja.cultivos.map((c) => [c.cultivo, c.ha, c.pct])).toEqual([["Maíz", 999, 100]]);
  });
});
