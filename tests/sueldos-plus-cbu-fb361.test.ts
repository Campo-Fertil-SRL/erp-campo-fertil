// FB-361: carga masiva del Plus de un mes (base del cálculo con %) y de los CBU.
import { beforeEach, describe, expect, it } from "vitest";
import readXlsxFile from "read-excel-file/node";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { cargarPlusCbu, planillaPlusCbu, COLUMNAS_PLUS_CBU } from "@/lib/sueldos/plusCbu";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { detallePeriodo, guardarConvenioPlus, guardarPorcentajes } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", B = "27111111117", C = "20222222223";
const CBU1 = "0110012345678901234567", CBU2 = "2850590940090418135201";

describe("FB-361: Plus base y CBU masivos", () => {
  let u = 0, rs = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    for (const [nombre, cuil, esChofer] of [["PEREZ JUAN", A, false], ["GOMEZ ANA", B, false], ["SOSA LUIS", C, true]] as const)
      await prisma.empleado.create({ data: { razonSocialId: rs, nombre, cuil, esChofer, area: "CAMPO", legajo: nombre.slice(0, 1) } });
  });

  it("el Plus de septiembre queda como base y octubre se calcula con el %; los CBU se guardan", async () => {
    await guardarConvenioPlus({ nombre: "Conv" }, u);
    const conv = await prisma.convenioPlus.findFirstOrThrow();
    await prisma.empleado.updateMany({ where: { esChofer: false }, data: { convenioPlusId: conv.id } });
    await guardarPorcentajes("2026-10", { [conv.id]: "5" }, u);
    const r = await cargarPlusCbu([COLUMNAS_PLUS_CBU, ["Campo Fértil SRL", "P", A, "PEREZ JUAN", "", CBU1, 100000], ["CF", "G", B, "GOMEZ ANA", "", "", "50.000,50"], ["", "S", C, "SOSA LUIS", "", CBU2, ""]], "2026-09", u);
    expect(r).toMatchObject({ ok: true, plus: 2, cbu: 2, recalculados: 0, omitidas: [] });
    const emps = await prisma.empleado.findMany({ orderBy: { cuil: "asc" } });
    expect(emps.map((e) => [e.nombre, e.cbu, e.plusBase?.toString() ?? null, e.plusBasePeriodo])).toEqual([
      ["PEREZ JUAN", CBU1, "100000", "2026-09"], ["SOSA LUIS", CBU2, null, null], ["GOMEZ ANA", null, "50000.5", "2026-09"],
    ]);
    // Al importar octubre, el Plus sale de la base × 1,05
    const matriz = [ENC, ["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "1000", "0", "-100", "900"], ["2", "GOMEZ ANA", "24-May-16", B, "COM", "X", "1000", "0", "-100", "900"]];
    const pv = await prepararImportacionSueldos(matriz, { archivo: "Resumen_CF_10-2026.xlsx" });
    const imp = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-10", archivo: pv.archivo, filas: pv.filas }, u);
    if (!imp.ok) throw new Error(imp.error);
    const det = (await detallePeriodo(imp.periodoId))!;
    // FB-455: la importación no cambia la ficha: siguen con el legajo de la planilla del Plus (G, P)
    expect(det.filas.map((f) => [f.l.empleado.nombre, f.l.empleado.legajo, f.l.plus.toString(), f.l.plusAnterior?.toString()])).toEqual([["GOMEZ ANA", "G", "52500.53", "50000.5"], ["PEREZ JUAN", "P", "105000", "100000"]]);
    // Cambiar la base de septiembre después recalcula octubre
    expect(await cargarPlusCbu([COLUMNAS_PLUS_CBU, ["CF", "P", A, "", "", "", "200000"]], "2026-09", u)).toMatchObject({ ok: true, plus: 1, cbu: 0, recalculados: 1 });
    expect((await detallePeriodo(imp.periodoId))!.filas.find((f) => f.l.empleado.nombre === "PEREZ JUAN")!.l.plus.toString()).toBe("210000");
    // Si el mes ya está importado, el Plus va a su línea (como cargado a mano)
    expect(await cargarPlusCbu([COLUMNAS_PLUS_CBU, ["CF", "P", A, "", "", "", "111111"]], "2026-10", u)).toMatchObject({ ok: true, plus: 1 });
    const l = (await detallePeriodo(imp.periodoId))!.filas.find((f) => f.l.empleado.nombre === "PEREZ JUAN")!.l;
    expect([l.plus.toString(), l.plusManual]).toEqual(["111111", true]);
  });

  it("saltea las filas que no se pueden cargar y carga el resto", async () => {
    const r = await cargarPlusCbu([COLUMNAS_PLUS_CBU, ["CF", "P", A, "", "", CBU1, "100"], ["CF", "G", B, "", "", 2.85059094009004e21, ""], ["CF", "S", C, "", "", "", "10"], ["CF", "X", "20333333334", "NADIE", "", "", "1"], ["CF", "G", B, "", "", "123", "REVISAR"], ["OTRA SA", "", A, "", "", "", "5"]], "2026-09", u);
    if (!r.ok) throw new Error(r.error);
    expect([r.plus, r.cbu]).toEqual([1, 1]);
    const t = r.omitidas.join(" | ");
    expect(t).toMatch(/Fila 3 .*como número/);
    expect(t).toMatch(/Fila 4 .*chofer/);
    expect(t).toMatch(/Fila 5 \(NADIE\): no está cargado/);
    expect(t).toMatch(/Fila 6 .*22 dígitos/);
    expect(t).toMatch(/Fila 6 .*REVISAR/);
    expect(t).toMatch(/Fila 7 .*no se reconoce la empresa/);
    expect(await prisma.empleado.count({ where: { OR: [{ cbu: { not: null } }, { plusBase: { not: null } }] } })).toBe(1);
  });

  it("acepta la base de datos de sueldos: busca sin CUIL por nombre y asigna el convenio según el gremio (FB-381)", async () => {
    await prisma.empleado.update({ where: { razonSocialId_cuil: { razonSocialId: rs, cuil: B } }, data: { cuil: "27999999990" } });
    const enc = ["Empresa", "Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "CBU", "SECTOR", "PLUS SEPTIEMBRE DE 2026"];
    const r = await cargarPlusCbu([enc,
      ["CAMPO FERTIL", 1, "PEREZ JUAN", "", Number(A), "ETA", "PEGR", CBU1, "CAMPO", 791247.91],
      ["CAMPO FERTIL", null, "GOMEZ ANA", "", null, "COM", null, CBU2, "ADM", 2216717.35],
      ["CAMPO FERTIL", 9, "SOSA LUIS", "", Number(C), "TRA", "CHOFE", null, "CHOFER", "-"],
    ], "2026-09", u);
    if (!r.ok) throw new Error(r.error);
    expect([r.plus, r.cbu, r.convenios, r.omitidas]).toEqual([2, 2, 2, []]);
    const emps = await prisma.empleado.findMany({ include: { convenioPlus: true }, orderBy: { nombre: "asc" } });
    expect(emps.map((e) => [e.nombre, e.cbu, e.plusBase?.toString() ?? null, e.convenioPlus?.nombre ?? null])).toEqual([
      ["GOMEZ ANA", CBU2, "2216717.35", "COM"], ["PEREZ JUAN", CBU1, "791247.91", "ETA"], ["SOSA LUIS", null, null, null],
    ]);
    const r2 = await cargarPlusCbu([enc, ["CAMPO FERTIL", 1, "PEREZ JUAN", "", Number(A), "ETA", "", CBU1, "", 791247.91]], "2026-09", u);
    expect(r2).toMatchObject({ ok: true, cbu: 0, convenios: 0 });
    expect(await prisma.convenioPlus.count()).toBe(2);
  });

  it("con la columna Gremio, el gremio define el convenio", async () => {
    const r = await cargarPlusCbu([["Empresa", "Nombre", "CUIL", "Gremio", "CBU"], ["CF", "PEREZ JUAN", A, "ETA", CBU1]], "2026-09", u);
    expect(r).toMatchObject({ ok: true, convenios: 1 });
  });

  it("la planilla trae a los empleados con el CBU como texto", async () => {
    await prisma.empleado.updateMany({ where: { cuil: A }, data: { cbu: CBU1, plusBase: 7000, plusBasePeriodo: "2026-09" } });
    const hojas = await readXlsxFile(await planillaPlusCbu("2026-09"));
    const datos = hojas[0].data;
    expect(datos[0]).toEqual(COLUMNAS_PLUS_CBU);
    const juan = datos.find((f) => f[2] === A)!;
    expect([juan[5], juan[6]]).toEqual([CBU1, 7000]);
  });
});
