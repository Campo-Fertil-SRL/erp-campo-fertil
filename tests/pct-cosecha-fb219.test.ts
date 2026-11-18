import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { contratoDe, costoPctCosecha, describirContrato, granoDe } from "@/lib/agro/arrendamiento";
import type { TablaCotizaciones } from "@/lib/cotizaciones";

const D = (x: number) => new Decimal(x);
const sinTabla = {} as TablaCotizaciones;
const hoy = new Date("2027-05-01T00:00:00Z");

describe("FB-219: contrato a «% de cosecha»", () => {
  it("rendimiento (t/ha) × ha contratadas × % × precio del cereal", () => {
    // 300 t de soja en 100 ha = 3 t/ha; 100 ha contratadas al 30 % = 90 t × $ 300.000 = $ 27.000.000
    const r = costoPctCosecha(D(30), D(100), [{ cultivo: "Soja", grano: "SOJA", tn: D(300), ha: D(100), precioTn: D(300000) }], hoy, sinTabla);
    expect([r.tn.toString(), r.ars.toString()]).toEqual(["90", "27000000"]);
  });

  it("con dos cultivos, cada uno con su rendimiento y su precio según sus hectáreas", () => {
    const r = costoPctCosecha(D(30), D(200), [
      { cultivo: "Soja", grano: "SOJA", tn: D(300), ha: D(100), precioTn: D(300000) },
      { cultivo: "Maíz", grano: "MAIZ", tn: D(800), ha: D(100), precioTn: D(200000) },
    ], hoy, sinTabla);
    expect([r.tn.toString(), r.ars.toString()]).toEqual(["330", "75000000"]); // 90 t de soja + 240 t de maíz
  });

  it("sin cosecha todavía no hay costo (con aclaración); el contrato se describe con su %", () => {
    expect(costoPctCosecha(D(30), D(100), [{ cultivo: "Soja", grano: "SOJA", tn: D(0), ha: D(100), precioTn: null }], hoy, sinTabla)).toMatchObject({ nota: expect.stringContaining("sin cosecha") });
    const c = contratoDe({ forma: "PCT_COSECHA", moneda: null, grano: null, valorHa: "30" });
    expect(c && describirContrato(c)).toBe("30 % de la cosecha");
    expect([granoDe("Soja 1ra"), granoDe("Maíz tardío"), granoDe("Colza")]).toEqual(["SOJA", "MAIZ", null]);
  });

  it("sin precio en la cosecha y sin grano de pizarra, avisa", () => {
    expect(costoPctCosecha(D(30), D(100), [{ cultivo: "Colza", grano: null, tn: D(100), ha: D(100), precioTn: null }], hoy, sinTabla).error).toContain("precio de la cosecha de Colza");
  });
});
