// FB-364: el Plus se actualiza con el convenio del sector; en la ficha se puede poner otro; sin sector, 0 %.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { asignarSector, detallePeriodo, editarEmpleado, guardarConvenioPlus, guardarPorcentajes, guardarSector } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", B = "27111111117", C = "20222222223";

describe("FB-364: Plus por sector", () => {
  let u = 0, rs = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  });

  it("cada uno con el % del convenio de su sector, salvo el convenio propio; sin sector queda igual", async () => {
    await guardarConvenioPlus({ nombre: "COM" }, u); await guardarConvenioPlus({ nombre: "ETA" }, u);
    const [com, eta] = await prisma.convenioPlus.findMany({ orderBy: { id: "asc" } });
    await guardarPorcentajes("2026-10", { [com.id]: "10", [eta.id]: "5" }, u);
    expect((await guardarSector({ nombre: "Administración", convenioPlusId: String(com.id), area: "ADMINISTRACION" }, u)).ok).toBe(true);
    expect(await guardarSector({ nombre: "administración", area: "OTRO" }, u)).toMatchObject({ ok: false });
    await guardarSector({ nombre: "Ventas", convenioPlusId: String(com.id), area: "ADMINISTRACION" }, u);
    const [adm, ven] = await prisma.sectorSueldo.findMany({ orderBy: { id: "asc" } });
    for (const [n, cuil] of [["ANA", A], ["BETO", B], ["CARLA", C]]) await prisma.empleado.create({ data: { razonSocialId: rs, nombre: n, cuil, area: "CAMPO", legajo: n[0], plusBase: 100000, plusBasePeriodo: "2026-09" } });
    const [ana, beto] = await prisma.empleado.findMany({ orderBy: { nombre: "asc" } });
    expect((await asignarSector([ana.id], adm.id, true, u)).ok).toBe(true);
    await asignarSector([beto.id], ven.id, true, u);
    // Beto: excepción en la ficha con ETA
    expect((await editarEmpleado(beto.id, { area: "ADMINISTRACION", esChofer: false, activo: true, convenioPlusId: String(eta.id), sectorId: String(ven.id) }, u)).ok).toBe(true);
    expect((await prisma.empleado.findUniqueOrThrow({ where: { id: ana.id } })).area).toBe("ADMINISTRACION");
    const fila = (n: string, cuil: string) => [n[0], n, "24-May-16", cuil, "COM", "X", "1000", "0", "-100", "900"];
    const pv = await prepararImportacionSueldos([ENC, fila("ANA", A), fila("BETO", B), fila("CARLA", C)], { archivo: "Resumen_CF_10-2026.xlsx" });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-10", archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    const det = (await detallePeriodo(r.periodoId))!;
    expect(det.filas.map((f) => [f.l.empleado.nombre, f.l.plus.toString()])).toEqual([["ANA", "110000"], ["BETO", "105000"], ["CARLA", "100000"]]);
  });
});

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
