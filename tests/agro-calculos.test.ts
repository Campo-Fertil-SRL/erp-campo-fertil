import { describe, expect, it } from "vitest";
import { prorratear, rendimiento, costoPromedio, parsearEscalas, porcentajeEscala, resultadoSiembra } from "@/lib/agro/calculos";

const suma = (r: { importe: { toString(): string } }[]) => r.reduce((a, x) => a + Number(x.importe.toString()), 0);

describe("prorrateo", () => {
  it("por hectáreas, con la suma exacta aunque haya redondeo", () => {
    const r = prorratear("1000", "HECTAREAS", [{ siembraId: 1, hectareas: 1 }, { siembraId: 2, hectareas: 1 }, { siembraId: 3, hectareas: 1 }]);
    expect(r.map((x) => x.importe.toString()).sort()).toEqual(["333.33", "333.33", "333.34"]);
    expect(suma(r)).toBe(1000);
  });
  it("por producción, porcentaje y manual", () => {
    const p = prorratear("900", "PRODUCCION", [{ siembraId: 1, toneladas: 200 }, { siembraId: 2, toneladas: 100 }]);
    expect(p.map((x) => x.importe.toString())).toEqual(["600", "300"]);
    const pc = prorratear("1000", "PORCENTAJE", [{ siembraId: 1, porcentaje: 70 }, { siembraId: 2, porcentaje: 30 }]);
    expect(pc.map((x) => x.importe.toString())).toEqual(["700", "300"]);
    expect(() => prorratear("1000", "PORCENTAJE", [{ siembraId: 1, porcentaje: 70 }])).toThrow(/100/);
    expect(() => prorratear("1000", "MANUAL", [{ siembraId: 1, importe: 400 }, { siembraId: 2, importe: 500 }])).toThrow(/suman/);
    expect(prorratear("1000", "MANUAL", [{ siembraId: 1, importe: 400 }, { siembraId: 2, importe: 600 }])[1].porcentaje.toString()).toBe("60");
  });
  it("errores claros: sin producción, directo a varias, sin siembras", () => {
    expect(() => prorratear("100", "PRODUCCION", [{ siembraId: 1, toneladas: 0 }])).toThrow(/producción/);
    expect(() => prorratear("100", "DIRECTO", [{ siembraId: 1 }, { siembraId: 2 }])).toThrow(/una sola/);
    expect(() => prorratear("100", "HECTAREAS", [])).toThrow(/siembras/);
  });
});

describe("rendimiento, costo promedio y escalas", () => {
  it("kg/ha y t/ha", () => {
    const r = rendimiento("352.5", "100");
    expect([r.kgHa?.toString(), r.tnHa?.toString()]).toEqual(["3525", "3.525"]);
    expect(rendimiento("10", "0").kgHa).toBeNull();
  });
  it("costo promedio ponderado", () => {
    expect(costoPromedio(100, 10, 100, 20).toString()).toBe("15");
    expect(costoPromedio(0, 0, 50, 8).toString()).toBe("8");
    expect(costoPromedio(-5, 10, 10, 20).toString()).toBe("20"); // saldo negativo no pondera
  });
  it("escalas por rendimiento", () => {
    const { escalas, error } = parsearEscalas("0-2500: 1\n2500-3500: 1,5\n3500-: 2");
    expect(error).toBeUndefined();
    expect([porcentajeEscala(escalas, 2000), porcentajeEscala(escalas, 2500), porcentajeEscala(escalas, 9000)]).toEqual([1, 1.5, 2]);
    expect(parsearEscalas("0-3000: 1\n2500-4000: 2").error).toMatch(/superponen/);
    expect(parsearEscalas("hola").error).toMatch(/inválida/);
  });
});

describe("resultado de siembra", () => {
  it("costo productivo + logístico = costo real; por ha y por t", () => {
    const r = resultadoSiembra(100, 350, "70000000", { insumos: "12000000", labores: "8000000", gastos: "15000000", transporte: "5000000" });
    expect(r.costoProductivo.toString()).toBe("35000000");
    expect(r.costoTotal.toString()).toBe("40000000");
    expect(r.costoHa?.toString()).toBe("400000");
    expect(r.costoTn?.toString()).toBe("114285.71");
    expect(r.margen.toString()).toBe("30000000");
    expect(r.margenHa?.toString()).toBe("300000");
  });
});
