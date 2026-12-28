import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { armarArchivoBanco } from "../src/lib/sueldos/archivoBanco";
import { choferDeEmpleado } from "@/lib/sueldos/sueldos";

describe("FB-484: el chofer en el archivo del recibo", () => {
  it("va lo que falta pagar de su recibo (el neto − adelantos), como los demás", () => {
    const f = (nombre: string, neto: number) => ({ l: { neto, plus: 0, soloBanco: true, empleado: { nombre, legajo: "1", cbu: "0".repeat(22) } }, adelantos: new Decimal(0) });
    const r = armarArchivoBanco([f("A", 1000.4), f("B", 2000)], "2026-11", "recibo");
    expect(r.renglones.map((x) => x[1])).toEqual(["1.000,00", "2.000,00"]);
  });
});

describe("FB-389: chofer de un empleado por CUIL, DNI o nombre", () => {
  const ch = [
    { id: 1, cuil: null, dni: "25.123.456", nombre: "Eduardo", apellido: "Albornoz" },
    { id: 2, cuil: "20-30111222-3", dni: "30111222", nombre: "Ricardo Ángel", apellido: "Villa" },
    { id: 3, cuil: null, dni: "99", nombre: "Juan Miguel", apellido: "Gorosito" },
  ];
  it("CUIL, después DNI, después apellido y nombre", () => {
    expect(choferDeEmpleado(ch, { cuil: "20-30111222-3", nombre: "X" })?.id).toBe(2);
    expect(choferDeEmpleado(ch, { cuil: "20251234569", nombre: "X" })?.id).toBe(1);
    expect(choferDeEmpleado(ch, { cuil: "20000000001", nombre: "GOROSITO JUAN MIGUEL" })?.id).toBe(3);
    expect(choferDeEmpleado(ch, { cuil: "20000000001", nombre: "PEREZ JUAN" })).toBeUndefined();
  });
});
