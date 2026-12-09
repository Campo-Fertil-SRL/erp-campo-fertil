// FB-344/345: chofer ↔ fletero ↔ dominio en la orden de carga y en el viaje.
import { describe, expect, it } from "vitest";
import { completarFletero, elegirDeFletero, valorElegido } from "@/lib/viajes/fleteroAuto";

const datos = {
  "1": { choferes: [{ nombre: "Luis Sosa", cuil: "20-1" }, { nombre: "Ana Díaz", cuil: "27-2" }], equipos: [{ dominio: "AB123CD", acoplado: "AC456EF" }] },
  "2": { choferes: [{ nombre: "Pedro Gil", cuil: "20-3" }], equipos: [{ dominio: "ZZ999ZZ", acoplado: "" }, { dominio: "YY888YY", acoplado: "YA111" }] },
  "3": { choferes: [{ nombre: "Ana Díaz", cuil: "27-9" }], equipos: [] },
};
const C = { fletero: "f", chofer: "ch", cuil: "cu", dominio: "do", acoplado: "ac" };
const con = (x: Record<string, string>, k: string) => completarFletero({ ...x }, k, datos, C);

describe("FB-345: completar el fletero desde el chofer o el dominio", () => {
  it("el chofer completa el fletero, el CUIL y el dominio único", () => {
    expect(con({ ch: "luis  sosa" }, "ch")).toMatchObject({ f: "1", cu: "20-1", do: "AB123CD", ac: "AC456EF" });
  });
  it("con varios dominios no elige ninguno; el dominio completa el fletero y el acoplado", () => {
    expect(con({ ch: "Pedro Gil" }, "ch")).toMatchObject({ f: "2", cu: "20-3" });
    expect(con({ ch: "Pedro Gil" }, "ch").do).toBeUndefined();
    expect(con({ do: "yy888yy" }, "do")).toMatchObject({ f: "2", ac: "YA111", ch: "Pedro Gil", cu: "20-3" });
    expect(con({ do: "YY888YY", ac: "OTRO" }, "do")).toMatchObject({ f: "2", ac: "OTRO" }); // FB-358
    // FB-358: con chofer y fletero ya elegidos, cambiar el dominio (aunque sea de otro fletero) no los cambia
    expect(con({ f: "1", ch: "Luis Sosa", cu: "20-1", do: "AB123CD" }, "do")).toMatchObject({ f: "1", ch: "Luis Sosa", do: "AB123CD" });
    expect(con({ f: "1", ch: "Luis Sosa", cu: "20-1", do: "ZZ999ZZ" }, "do")).toMatchObject({ f: "1", ch: "Luis Sosa", cu: "20-1", do: "ZZ999ZZ" });
  });
  it("un chofer de dos fleteros no elige el fletero (salvo que ya esté elegido uno de ellos)", () => {
    expect(con({ ch: "Ana Díaz" }, "ch").f).toBeUndefined();
    expect(con({ f: "3", ch: "Ana Díaz" }, "ch")).toMatchObject({ f: "3", cu: "27-9" });
  });
  it("al cambiar de fletero borra el chofer y el dominio de otro, y deja lo escrito a mano", () => {
    expect(con({ f: "2", ch: "Luis Sosa", cu: "20-1", do: "AB123CD", ac: "AC456EF" }, "f")).toMatchObject({ f: "2", ch: "Pedro Gil", cu: "20-3", do: "", ac: "" });
    expect(con({ f: "2", ch: "Juan Nuevo", do: "NUEVO1" }, "f")).toMatchObject({ ch: "Juan Nuevo", do: "NUEVO1" });
    expect(con({ ch: "Juan Nuevo" }, "ch")).toEqual({ ch: "Juan Nuevo" });
  });
  it("FB-347: elegir de la lista desplegable pone el fletero y completa el resto", () => {
    expect(elegirDeFletero({ do: "AB123CD" }, "3|0", "choferes", datos, C)).toMatchObject({ f: "3", ch: "Ana Díaz", cu: "27-9", do: "" });
    expect(elegirDeFletero({}, "2|1", "equipos", datos, C)).toMatchObject({ f: "2", do: "YY888YY", ac: "YA111", ch: "Pedro Gil" });
    expect(valorElegido({ f: "3", ch: "ana díaz" }, "choferes", datos, C)).toBe("3|0");
    expect(valorElegido({ ch: "Ana Díaz" }, "choferes", datos, C)).toBe("1|1");
    expect(valorElegido({ ch: "Otro" }, "choferes", datos, C)).toBe("");
  });
  it("FB-349: el chofer trae el equipo que maneja; el dominio trae su chofer", () => {
    const dd = { "5": { choferes: [{ nombre: "Juan", cuil: "20-5", dominio: "BB222BB" }, { nombre: "Rosa", cuil: "27-6", dominio: "" }], equipos: [{ dominio: "AA111AA", acoplado: "AX1" }, { dominio: "BB222BB", acoplado: "BX2" }] } };
    const cc = (x: Record<string, string>, k: string) => completarFletero({ ...x }, k, dd, C);
    expect(cc({ ch: "Juan" }, "ch")).toMatchObject({ f: "5", cu: "20-5", do: "BB222BB", ac: "BX2" });
    expect(cc({ f: "5", ch: "Juan", do: "AA111AA", ac: "AX1" }, "ch")).toMatchObject({ do: "AA111AA", ac: "AX1" }); // FB-358: lo cargado no se pisa
    expect(cc({ do: "BB222BB" }, "do")).toMatchObject({ f: "5", ch: "Juan", cu: "20-5", ac: "BX2" });
    expect(cc({ ch: "Rosa" }, "ch").do).toBeUndefined(); // sin equipo asignado y con dos equipos: se elige
    expect(elegirDeFletero({}, "5|0", "choferes", dd, C)).toMatchObject({ f: "5", ch: "Juan", do: "BB222BB", ac: "BX2" });
    expect(cc({ f: "5" }, "f")).toEqual({ f: "5" }); // dos choferes: no se elige solo
  });
});
