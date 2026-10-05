import { describe, expect, it } from "vitest";
import { formatearMonto, montoSinFormato, reformatearMonto } from "@/components/CampoMonto";
import { parsearNumero } from "@/lib/validaciones";

// Simula tipear de a una tecla al final del campo
const tipear = (teclas: string, decimales = 2) => {
  let texto = "", valor = "";
  for (const t of teclas) {
    const nuevo = texto + t;
    const r = reformatearMonto(nuevo, nuevo.length, texto, decimales);
    texto = r.texto; valor = r.sinFormato;
  }
  return { texto, valor };
};

describe("FB-067: importes con puntos de miles y coma decimal", () => {
  it("formatea mientras se escribe", () => {
    expect(tipear("1234567")).toEqual({ texto: "1.234.567", valor: "1234567" });
    expect(tipear("1234567,89")).toEqual({ texto: "1.234.567,89", valor: "1234567.89" });
    expect(tipear("25000,5")).toEqual({ texto: "25.000,5", valor: "25000.5" });
    expect(tipear("1234,")).toEqual({ texto: "1.234,", valor: "1234" });
  });
  it("el punto del teclado numérico es la coma decimal; máximo 2 decimales", () => {
    expect(tipear("1500.75")).toEqual({ texto: "1.500,75", valor: "1500.75" });
    expect(tipear("10,999")).toEqual({ texto: "10,99", valor: "10.99" });
    expect(tipear(",5")).toEqual({ texto: "0,5", valor: "0.5" });
  });
  it("ignora letras y ceros a la izquierda", () => {
    expect(tipear("$00a12b3")).toEqual({ texto: "123", valor: "123" });
  });
  it("al pegar entiende «1234.56», «1.234,56» y «1.234.567»", () => {
    expect(reformatearMonto("1234.56", 7, "", 2)).toMatchObject({ texto: "1.234,56", sinFormato: "1234.56" });
    expect(reformatearMonto("1.234,56", 8, "", 2)).toMatchObject({ texto: "1.234,56", sinFormato: "1234.56" });
    expect(reformatearMonto("1.234.567", 9, "", 2)).toMatchObject({ texto: "1.234.567", sinFormato: "1234567" });
  });
  it("el cursor queda después del mismo dígito (editar en el medio)", () => {
    // "1.234" → se borra el "1": queda "234" con el cursor al principio
    expect(reformatearMonto(".234", 0, "1.234", 2)).toMatchObject({ texto: "234", cursor: 0 });
    // "1.234" → se agrega un 5 después del 1: "15.234"? → "15234" = "15.234", cursor después del 5
    expect(reformatearMonto("15.234", 2, "1.234", 2)).toMatchObject({ texto: "15.234", cursor: 2 });
  });
  it("valores guardados y formato para mostrar", () => {
    expect(montoSinFormato("1.234,50")).toBe("1234.50");
    expect(montoSinFormato(1234.5)).toBe("1234.5");
    expect(montoSinFormato("abc")).toBe("");
    expect(formatearMonto("1234567.8")).toBe("1.234.567,8");
  });
  it("el servidor entiende lo que envía el campo (número sin formato)", () => {
    for (const t of ["1234567.89", "1500.75", "0.5", "1234567", "25000"]) expect(parsearNumero(t)).toBe(t);
  });
});
