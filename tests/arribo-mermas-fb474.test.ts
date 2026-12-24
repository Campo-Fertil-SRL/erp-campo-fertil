// FB-474: confirmación de arribo con bruto, tara, humedad, volátil y manipuleo: mermas del cereal (modificables) y neto.
import { describe, expect, it } from "vitest";
import { calcularArribo, mermaHumedadDeTabla } from "@/lib/planta/mermaArribo";
import { leerPesadaArribo } from "@/lib/arca/emitirCpe";
import type { ReglasMerma } from "@/lib/planta/calculos";

const soja: ReglasMerma = { base: 13.5, tabla: [{ humedad: 14, pct: 0.69 }, { humedad: 14.5, pct: 1.38 }, { humedad: 15, pct: 2.07 }], volatil: 0.25, manipuleo: 0.1, zaranda: 0 };

describe("FB-474: neto del arribo", () => {
  it("la merma por humedad sale de la tabla del cereal; volátil, manipuleo y zaranda de sus %", () => {
    expect(mermaHumedadDeTabla(soja, 14.7)).toBe(1.38);
    expect(mermaHumedadDeTabla(soja, 13)).toBe(0); // hasta la base no hay merma
    const c = calcularArribo({ bruto: 45000, tara: 15000, humedad: 14.7, volatil: 0.25, manipuleo: 0.1 }, soja);
    expect(c).toMatchObject({ kgSinMerma: 30000, porTabla: true, pct: { humedad: 1.38, volatil: 0.25, manipuleo: 0.1, zaranda: 0 }, kg: { humedad: 414, volatil: 75, manipuleo: 30, zaranda: 0 }, mermaKg: 519, neto: 29481 });
  });

  it("todo se puede cambiar: lo escrito manda sobre el cereal", () => {
    const c = calcularArribo({ bruto: 45000, tara: 15000, humedad: 14.7, volatil: 0.5, manipuleo: 0, mermaHumedad: 2, zaranda: 0.3 }, soja);
    expect(c.kg).toEqual({ humedad: 600, volatil: 150, manipuleo: 0, zaranda: 90 });
    expect(c.neto).toBe(29160);
    // sin tabla ni merma escrita: humedad 0
    expect(calcularArribo({ bruto: 45000, tara: 15000, humedad: 16, volatil: 0, manipuleo: 0 }, null)).toMatchObject({ porTabla: false, mermaKg: 0, neto: 30000 });
  });

  it("bruto, tara y humedad son obligatorios; los % se revisan", () => {
    expect(leerPesadaArribo({ pesoBruto: "45.000", pesoTara: "15.000", humedad: "14,7" })).toEqual({ ok: true, bruto: 45000, tara: 15000, humedad: 14.7, volatil: 0, manipuleo: 0, mermaHumedad: null, zaranda: null });
    expect(leerPesadaArribo({ pesoBruto: "45000", pesoTara: "15000", humedad: "14.7", volatil: "0,25", manipuleo: "0,1", mermaHumedad: "1,5", zaranda: "" })).toMatchObject({ ok: true, volatil: 0.25, manipuleo: 0.1, mermaHumedad: 1.5, zaranda: null });
    expect(leerPesadaArribo({ pesoBruto: "45000", pesoTara: "15000" })).toMatchObject({ ok: false, error: /humedad/ });
    expect(leerPesadaArribo({ pesoBruto: "45000", pesoTara: "15000", humedad: "14", volatil: "x" })).toMatchObject({ ok: false, error: /volátil/ });
    expect(leerPesadaArribo({ pesoBruto: "45000", pesoTara: "15000", humedad: "14", mermaHumedad: "70" })).toMatchObject({ ok: false, error: /humedad/ });
  });
});
