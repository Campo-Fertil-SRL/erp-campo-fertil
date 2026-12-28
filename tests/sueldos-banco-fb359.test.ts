import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import readXlsxFile from "read-excel-file/node";
import { armarArchivoBanco, montoCresium, xlsxCresium, COLUMNAS_CRESIUM } from "../src/lib/sueldos/archivoBanco";

const fila = (nombre: string, neto: number, plus: number, adel: number, cbu: string | null, soloBanco = false) =>
  ({ l: { neto, plus, soloBanco, empleado: { nombre, legajo: "7", cbu } }, adelantos: new Decimal(adel) });

describe("FB-359: archivos de Cresium", () => {
  it("formatea el monto como la plantilla", () => {
    expect(montoCresium(150000.5)).toBe("150.000,50");
    expect(montoCresium(89500)).toBe("89.500,00");
    expect(montoCresium(1234567.891)).toBe("1.234.567,89");
    expect(montoCresium(12)).toBe("12,00");
  });
  const filas = [
    fila("Ana", 800000, 105000, 100000, "0".repeat(22)),
    fila("Beto", 500000, 0, 0, "1".repeat(22)),
    fila("Chofer", 900000, 0, 0, "2".repeat(22), true),
    fila("Sin CBU", 400000, 50000, 0, null),
    fila("Todo adelantado", 300000, 20000, 300000, "3".repeat(22)),
  ];
  it("recibo: neto menos adelantos, con choferes; sin CBU queda afuera", () => {
    const r = armarArchivoBanco(filas, "2026-11", "recibo");
    expect(r.renglones.map((x) => [x[0], x[1], x[2], x[5]])).toEqual([
      ["0".repeat(22), "700.000,00", "Haberes", "Recibo NOV26"],
      ["1".repeat(22), "500.000,00", "Haberes", "Recibo NOV26"],
      ["2".repeat(22), "900.000,00", "Haberes", "Recibo NOV26"],
    ]);
    expect(r.sinCbu).toEqual(["Sin CBU"]);
    expect(r.total.toString()).toBe("2100000");
    // FB-483: Nota interna = solo el nombre (sin el legajo)
    expect(r.renglones.every((x) => !String(x[6]).includes("Leg."))).toBe(true);
  });
  it("plus: el Plus del mes, sin choferes ni Plus en cero", () => {
    const r = armarArchivoBanco(filas, "2026-11", "plus");
    expect(r.renglones.map((x) => [x[0], x[1], x[2]])).toEqual([["0".repeat(22), "105.000,00", "Varios"], ["3".repeat(22), "20.000,00", "Varios"]]);
    // FB-483: en el del Plus, la Referencia es el nombre del mes
    expect(r.renglones.map((x) => x[5])).toEqual(["Noviembre 2026", "Noviembre 2026"]);
    expect(r.sinCbu).toEqual(["Sin CBU"]);
  });
  it("el Excel tiene las columnas de la plantilla y el CBU como texto", async () => {
    const r = armarArchivoBanco(filas, "2026-11", "recibo");
    const hojas = await readXlsxFile(xlsxCresium(r.renglones));
    const datos = (Array.isArray(hojas[0]) ? hojas : (hojas as unknown as { data: unknown[][] }[])[0].data) as unknown[][];
    expect(datos[0]).toEqual(COLUMNAS_CRESIUM);
    expect(datos[1][0]).toBe("0".repeat(22));
    expect(datos[1][1]).toBe("700.000,00");
  });
});
