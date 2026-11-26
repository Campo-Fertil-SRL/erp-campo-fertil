import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("FB-293: la imagen del servidor tiene lo que el seed necesita", () => {
  it("copia tsconfig.json (el seed importa src/lib, que usa los «@/…»)", () => {
    const docker = readFileSync("Dockerfile", "utf8");
    const runner = docker.slice(docker.indexOf("AS runner"));
    expect(runner).toMatch(/COPY[^\n]*\/app\/tsconfig\.json/);
    expect(readFileSync("prisma/seed.ts", "utf8")).toMatch(/import\("\.\.\/src\/lib\//);
  });
});

describe("FB-294: PDF con varias tablas", () => {
  it("una hoja por sección, con estilos de fila", async () => {
    const { reporteAPdfSecciones } = await import("@/lib/reportes/salida");
    const r = { columnas: [{ titulo: "Concepto" }, { titulo: "Total", tipo: "pesos" as const }], filas: [["A. Ingresos", null], ["RESULTADO OPERATIVO (EBIT)", 10], ["INDICADORES", null]], estilos: ["seccion" as const, "resultado" as const, "bloque" as const] };
    const pdf = await reporteAPdfSecciones("Prueba", [{ subtitulo: "Total", r }, { subtitulo: "AB123CD", r }, { subtitulo: "AC456DE", r }]);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBe(3);
  });
});
