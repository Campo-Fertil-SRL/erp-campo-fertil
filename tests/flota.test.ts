import { describe, expect, it } from "vitest";
import { diasParado } from "@/lib/flota/estados";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("diasParado", () => {
  const tramos = [
    { desde: d("2026-01-01"), hasta: d("2026-01-05"), cuentaParado: false },
    { desde: d("2026-01-05"), hasta: d("2026-01-08"), cuentaParado: true }, // 3 días
    { desde: d("2026-01-08"), hasta: d("2026-01-20"), cuentaParado: false },
    { desde: d("2026-01-20"), hasta: null, cuentaParado: true }, // abierto
  ];
  it("suma solo estados que cuentan como parado, recortando a la ventana", () => {
    expect(diasParado(tramos, d("2026-01-01"), d("2026-01-25"))).toBe(8);
    expect(diasParado(tramos, d("2026-01-06"), d("2026-01-21"))).toBe(3);
  });
  it("ventana sin tramos parados da 0", () => {
    expect(diasParado(tramos, d("2026-01-10"), d("2026-01-15"))).toBe(0);
  });
});
