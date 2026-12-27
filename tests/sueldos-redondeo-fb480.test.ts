// FB-480: el total a pagar (recibo + Plus) se redondea una sola vez; se paga en pesos enteros.
import { describe, expect, it } from "vitest";
import { partesEnPesos } from "@/lib/sueldos/redondeo";
import { desgloseLinea, plusDelMes } from "@/lib/sueldos/sueldos";
import { importeArchivo } from "@/lib/sueldos/archivoBanco";
import Decimal from "decimal.js";

describe("FB-480: redondeo del total", () => {
  it("el caso de Gerard: 1.069.161,37 + Plus 1.070.354,74 + 2,7 % = 2.168.416", () => {
    const plus = plusDelMes("1070354.74", "2.7");
    expect(plus.toString()).toBe("1099254.32");
    expect(Object.fromEntries(Object.entries(partesEnPesos("1069161.37", plus)).map(([k, v]) => [k, v.toString()]))).toEqual({ recibo: "1069161", plus: "1099255", total: "2168416" });
    const d = desgloseLinea({ neto: "1069161.37", plus, ajustePlus: "0", soloBanco: false }, [], []);
    expect([d.aPagar, d.recibo.aPagar, d.plus.aPagar, d.saldo].map(String)).toEqual(["2168416", "1069161", "1099255", "2168416"]);
    // los archivos del banco suman lo mismo
    const l = { neto: "1069161.37", plus, ajustePlus: "0", soloBanco: false, empleado: { nombre: "GERARD", legajo: "29", cbu: null } };
    expect([importeArchivo({ l, adelantos: new Decimal(0) }, "recibo"), importeArchivo({ l, adelantos: new Decimal(0) }, "plus")].map(String)).toEqual(["1069161", "1099255"]);
  });

  it("con adelantos y pagos, el total sigue redondeado una sola vez", () => {
    const d = desgloseLinea({ neto: "1000.40", plus: "500.40", ajustePlus: "0", soloBanco: false }, [{ importe: "100", sobre: "RECIBO" }], [{ importe: "900", concepto: "RECIBO" }]);
    // 1000,40 − 100 = 900,40 → 900; total 1400,80 → 1401: Plus 501
    expect([d.recibo.aPagar, d.plus.aPagar, d.aPagar, d.saldo].map(String)).toEqual(["900", "501", "1401", "501"]);
    // sin centavos, como siempre
    expect(String(desgloseLinea({ neto: "1000", plus: "500", soloBanco: false }, [], []).aPagar)).toBe("1500");
  });
});
