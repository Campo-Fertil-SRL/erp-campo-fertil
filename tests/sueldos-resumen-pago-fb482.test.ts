// FB-482: resumen breve de cada pago de sueldos.
import { describe, expect, it } from "vitest";
import { resumenPago } from "@/lib/sueldos/resumenPago";

const partes = new Map([[1, { recibo: "900", plus: "1000" }], [2, { recibo: "800", plus: "0" }], [3, { recibo: "2500", plus: "0", chofer: true }]]);
const it_ = (sueldoEmpleadoId: number, importe: string, concepto: string, nombre = `E${sueldoEmpleadoId}`) => ({ sueldoEmpleadoId, importe, concepto, nombre });

describe("FB-482: resumen del pago", () => {
  it("todos, recibo + Plus, monto total", () => {
    expect(resumenPago([it_(1, "900", "RECIBO"), it_(1, "1000", "PLUS"), it_(2, "800", "RECIBO"), it_(3, "2500", "RECIBO")], partes, [1, 2, 3])).toBe("Pago a todos los empleados (3) · recibo + Plus · monto total");
  });
  it("importe igual a cada uno; sin los choferes", () => {
    expect(resumenPago([it_(1, "500", "RECIBO"), it_(2, "500", "RECIBO")], partes, [1, 2, 3])).toBe("Pago a todos los empleados sin los choferes (2) · recibo · importe igual $ 500 a cada uno");
  });
  it("uno solo o algunos, montos distintos", () => {
    expect(resumenPago([it_(1, "300", "PLUS", "PEREZ JUAN")], partes, [1, 2, 3])).toBe("Pago a PEREZ JUAN · Plus · montos distintos");
    expect(resumenPago([it_(1, "300", "RECIBO"), it_(3, "100", "RECIBO")], partes, [1, 2, 3])).toBe("Pago a 2 empleados · recibo · montos distintos");
  });
});
