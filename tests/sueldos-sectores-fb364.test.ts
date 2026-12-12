// FB-371: orden de los convenios del Plus (los sectores de FB-364 ya no se usan: FB-381).
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { guardarConvenioPlus } from "@/lib/sueldos/sueldos";


describe("FB-371: orden de los convenios", () => {
  it("los nuevos van al final y el orden se puede cambiar", async () => {
    await limpiar();
    const u = await adminId();
    for (const n of ["UATRE", "COM", "URGARA"]) await guardarConvenioPlus({ nombre: n }, u);
    const lista = async () => (await prisma.convenioPlus.findMany({ orderBy: [{ orden: "asc" }, { nombre: "asc" }] })).map((c) => c.nombre);
    expect(await lista()).toEqual(["UATRE", "COM", "URGARA"]);
    const id = async (n: string) => (await prisma.convenioPlus.findFirstOrThrow({ where: { nombre: n } })).id;
    await guardarConvenioPlus({ id: await id("COM"), nombre: "COM", orden: "1" }, u);
    await guardarConvenioPlus({ id: await id("URGARA"), nombre: "URGARA", orden: "2" }, u);
    await guardarConvenioPlus({ id: await id("UATRE"), nombre: "UATRE", orden: "3" }, u);
    expect(await lista()).toEqual(["COM", "URGARA", "UATRE"]);
  });
});
