import { describe, expect, it } from "vitest";
import { armarAnalisis, leerParams } from "@/lib/reportes/analisis";
import { crearXlsx } from "@/lib/xlsx";

describe("FB-307: descargar todo para análisis", () => {
  it("parámetros por defecto y validados", () => {
    const hoy = new Date("2026-12-02T12:00:00Z");
    expect(leerParams({}, hoy)).toEqual({ desde: "2026-01", hasta: "2026-12", ciclo: "2026/2027" });
    expect(leerParams({ desde: "2025-07", hasta: "2025-03", ciclo: "2025/2026" }, hoy)).toEqual({ desde: "2025-07", hasta: "2026-12", ciclo: "2025/2026" });
    expect(leerParams({ desde: "x", ciclo: "25/26" }, hoy).ciclo).toBe("2026/2027");
  });

  it("arma solo las hojas que el usuario puede ver, con índice, y genera un Excel válido", async () => {
    const p = leerParams({});
    const soloPlanta = await armarAnalisis({ permisos: ["planta.ver", "reportes.exportar"] }, p);
    expect(soloPlanta.map((h) => h.nombre)).toEqual(["Índice", "Contratos de venta", "Stock de cereal"]);
    const todo = await armarAnalisis({ permisos: ["rentabilidad.ver", "rentabilidad_flota.ver", "campos.ver", "planta.ver", "tesoreria.ver", "stock.ver", "compras.ver", "combustible.ver", "mantenimiento.ver", "rendimientos.ver", "partes_hacienda.ver"], nombre: "Prueba" }, p);
    const nombres = todo.map((h) => h.nombre);
    expect(nombres).toEqual(expect.arrayContaining(["Índice", "Camiones - rentabilidad", "Flota - estado resultados", "Lotes - cosechado o no", "Arrendamientos", "Contratos de venta", "Caja y bancos", "Hacienda"]));
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(nombres.every((n) => n.length <= 31)).toBe(true);
    // El índice no tiene hojas que fallaron
    expect(JSON.stringify(todo[0].filas)).not.toContain("NO SE PUDO");
    const xlsx = crearXlsx(todo);
    expect(xlsx.subarray(0, 2).toString()).toBe("PK");
  });
});
