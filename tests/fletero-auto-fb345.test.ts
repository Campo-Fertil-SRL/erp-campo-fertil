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
});
