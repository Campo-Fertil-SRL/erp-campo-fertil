import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { listar } from "@/lib/entidades/servicio";
import { camposFiltrables, whereFiltrosCampo } from "@/lib/entidades/filtros";
import { filtrosElegidos, guardarFiltrosElegidos } from "@/lib/filtros";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-206: filtros que elige cada usuario", () => {
  it("se guardan por usuario y pantalla; sin elección, los de siempre", async () => {
    expect(await filtrosElegidos(actor, "viajes", ["a", "b", "c"], ["a"])).toEqual(["a"]);
    await guardarFiltrosElegidos(actor, "viajes", ["b", "c", "x"]);
    expect(await filtrosElegidos(actor, "viajes", ["a", "b", "c"], ["a"])).toEqual(["b", "c"]);
    expect(await filtrosElegidos(actor, "planta", ["a", "b"], ["a"])).toEqual(["a"]);
    await guardarFiltrosElegidos(actor, "viajes", null);
    expect(await filtrosElegidos(actor, "viajes", ["a", "b", "c"], ["a"])).toEqual(["a"]);
  });

  it("filtra por cualquier dato de la ficha: texto, opción, sí/no; solo los visibles", async () => {
    const def = obtenerEntidad("clientes")!;
    expect(camposFiltrables(def).map((c) => c.nombre)).toContain("localidad");
    await prisma.cliente.createMany({ data: [{ razonSocial: "A", localidad: "Rosario", condicionFiscal: "RI" }, { razonSocial: "B", localidad: "Pergamino" }, { razonSocial: "C", localidad: "rosario norte", interno: true }] });
    const nombres = async (sp: Record<string, string>, vis: string[]) => (await listar(def, { extra: whereFiltrosCampo(def, sp, vis) })).filas.map((f) => f.razonSocial).sort();
    expect(await nombres({ f_localidad: "ROSA" }, ["f_localidad"])).toEqual(["A", "C"]);
    expect(await nombres({ f_localidad: "ROSA", f_interno: "no" }, ["f_localidad", "f_interno"])).toEqual(["A"]);
    expect(await nombres({ f_localidad: "ROSA" }, [])).toEqual(["A", "B", "C"]); // filtro quitado: no se aplica
  });
});
