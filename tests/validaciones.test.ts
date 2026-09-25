import { describe, expect, it } from "vitest";
import { cuitValido, parsearNumero, campaniaValida, patenteValida, normalizarPatente, formatearCuit } from "@/lib/validaciones";
import { aCsv } from "@/lib/csv";
import { diasHasta } from "@/lib/formato";

describe("CUIT", () => {
  it("acepta CUIT válidos con o sin guiones", () => {
    expect(cuitValido("30-71234567-1")).toBe(true);
    expect(cuitValido("20123456786")).toBe(true);
  });
  it("rechaza dígito verificador incorrecto, largo o prefijo inválido", () => {
    expect(cuitValido("30-12345678-9")).toBe(false);
    expect(cuitValido("3071234567")).toBe(false);
    expect(cuitValido("99-71234567-1")).toBe(false);
  });
  it("formatea", () => expect(formatearCuit("30712345671")).toBe("30-71234567-1"));
});

describe("parsearNumero", () => {
  it.each([
    ["1.250,5", "1250.5"],
    ["1250.5", "1250.5"],
    ["1.234.567", "1234567"],
    ["12,75", "12.75"],
    ["-3", "-3"],
    ["", null],
    ["abc", "NaN"],
  ])("%s → %s", (e, s) => expect(parsearNumero(e)).toBe(s));
});

describe("campaña y patente", () => {
  it("campaña con años consecutivos", () => {
    expect(campaniaValida("2026/2027")).toBe(true);
    expect(campaniaValida("2026/2028")).toBe(false);
    expect(campaniaValida("26/27")).toBe(false);
  });
  it("patentes argentinas", () => {
    expect(patenteValida("AB 123 CD")).toBe(true);
    expect(patenteValida("abc123")).toBe(true);
    expect(normalizarPatente("ab-123-cd")).toBe("AB123CD");
    expect(patenteValida("!!")).toBe(false);
  });
});

describe("CSV", () => {
  it("usa ; y BOM, escapa comillas y neutraliza fórmulas pero no números negativos", () => {
    const csv = aCsv(["a", "b"], [["=SUMA(1)", 'x"y'], ["-5,2", "1;2"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("'=SUMA(1)");
    expect(csv).toContain('"x""y"');
    expect(csv).toContain("-5,2");
    expect(csv).toContain('"1;2"');
  });
});

describe("diasHasta", () => {
  it("cuenta días calendario", () => {
    const hoy = new Date(2026, 8, 25, 18, 0);
    expect(diasHasta(new Date("2026-10-05T00:00:00Z"), hoy)).toBe(10);
    expect(diasHasta(new Date("2026-09-20T00:00:00Z"), hoy)).toBe(-5);
  });
});
