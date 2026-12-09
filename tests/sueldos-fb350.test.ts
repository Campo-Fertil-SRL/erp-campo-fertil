// FB-350: sueldos: importar el resumen del contador, Plus, pagos parciales, adelantos, choferes y costo por área.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, datosDelNombre, fechaIngreso, inicialesEmpresa, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { anularAdelantoSueldo, anularPagoSueldo, cargarPlus, costoSueldosPorArea, crearAdelantoSueldo, detallePeriodo, editarEmpleado, guardarPorcentajes, pagarSueldos, plusDelMes, recalcularPlus } from "@/lib/sueldos/sueldos";
import { anularMovimiento } from "@/lib/finanzas/tesoreria";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
// CUIL de prueba válidos
const A = "20123456786", B = "27111111117", C = "20222222223";
const fila = (leg: string, nom: string, cuil: string, gre: string, rem: number, nor: number, ret: number) => [leg, nom, "24-May-16", cuil, gre, "X", String(rem), String(nor), String(ret), String(Math.round((rem + nor + ret) * 100) / 100)];

describe("FB-350: sueldos", () => {
  let u = 0, rs = 0, caja = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja sueldos", tipo: "CAJA" } })).id;
  });

  it("lee empresa y mes del nombre del archivo, y la fecha de ingreso", () => {
    expect(datosDelNombre("Resumen_CF_11-2026.xlsx")).toEqual({ sigla: "CF", periodo: "2026-11" });
    expect(datosDelNombre("Resumen_JN_11-26.xlsx")).toEqual({ sigla: "JN", periodo: "2026-11" });
    expect(inicialesEmpresa("Campo Fértil SRL")).toBe("CF");
    expect(inicialesEmpresa("Neifer Jorge (ejemplo)")).toBe("JN");
    expect(fechaIngreso("24-May-16")?.toISOString().slice(0, 10)).toBe("2016-05-24");
    expect(plusDelMes("100000", "5").toString()).toBe("105000");
  });

  it("importa, calcula el Plus con el % del convenio, paga en partes, descuenta adelantos y suma el costo por área", async () => {
    const matriz = [ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 100, -200), fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400), fila("3", "SOSA LUIS", C, "TRA", 3000, 500, -600), ["", "", "", "", "", "", "6000", "600", "-1200", "5400"]];
    const pv = await prepararImportacionSueldos(matriz, { archivo: "Resumen_CF_10-2026.xlsx" });
    expect([pv.razonSocialId, pv.periodo, pv.faltantes, pv.filas.length]).toEqual([rs, "2026-10", [], 3]); // la fila de totales se ignora
    expect(pv.filas.map((f) => [f.area, f.esChofer, f.errores.length])).toEqual([["CAMPO", false, 0], ["ADMINISTRACION", false, 0], ["TRANSPORTE", true, 0]]);
    const r1 = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-10", archivo: pv.archivo, filas: pv.filas }, u);
    if (!r1.ok) throw new Error(r1.error);
    // Octubre: Plus a mano (primer mes)
    let det = (await detallePeriodo(r1.periodoId))!;
    const lin = (n: string) => det.filas.find((f) => f.l.empleado.nombre === n)!;
    expect((await cargarPlus(lin("PEREZ JUAN").l.id, "100000", u)).ok).toBe(true);
    expect((await cargarPlus(lin("GOMEZ ANA").l.id, "50000", u)).ok).toBe(true);
    // Noviembre: % ETA 5, COM 10 → Plus 105.000 y 55.000
    await guardarPorcentajes("2026-11", { ETA: "5", COM: "10" }, u);
    const pv2 = await prepararImportacionSueldos(matriz.slice(0, 4), { archivo: "Resumen_CF_11-2026.xlsx" });
    const r2 = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-11", archivo: pv2.archivo, filas: pv2.filas }, u);
    if (!r2.ok) throw new Error(r2.error);
    det = (await detallePeriodo(r2.periodoId))!;
    expect(det.filas.map((f) => [f.l.empleado.nombre, f.l.plus.toString(), f.estado])).toEqual([["PEREZ JUAN", "105000", "PENDIENTE"], ["GOMEZ ANA", "55000", "PENDIENTE"], ["SOSA LUIS", "0", "SOLO_BANCO"]]);
    // A pagar = neto + Plus − adelantos (el chofer no suma)
    const juan = lin("PEREZ JUAN");
    expect(await crearAdelantoSueldo({ empleadoId: String(juan.l.empleadoId), fecha: "2026-11-15", periodo: "2026-11", importe: "200000", cuentaId: String(caja) }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/Supera/) });
    const ad = await crearAdelantoSueldo({ empleadoId: String(juan.l.empleadoId), fecha: "2026-11-15", periodo: "2026-11", importe: "5000", cuentaId: String(caja) }, u);
    if (!ad.ok) throw new Error(ad.error);
    det = (await detallePeriodo(r2.periodoId))!;
    expect([lin("PEREZ JUAN").aPagar.toString(), det.totales.aPagar.toString()]).toEqual(["100900", "157500"]); // 900 + 105000 − 5000 ; + 1600 + 55000
    // Pago parcial a todos, después el resto; no se puede pagar de más ni al chofer
    expect(await pagarSueldos({ fecha: "2026-12-05", cuentaId: String(caja), items: [{ lineaId: lin("SOSA LUIS").l.id, importe: "10" }] }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/chofer/) });
    const p1 = await pagarSueldos({ fecha: "2026-12-05", cuentaId: String(caja), items: [{ lineaId: lin("PEREZ JUAN").l.id, importe: "50000" }, { lineaId: lin("GOMEZ ANA").l.id, importe: "30000" }] }, u);
    if (!p1.ok) throw new Error(p1.error);
    expect(await pagarSueldos({ fecha: "2026-12-06", cuentaId: String(caja), items: [{ lineaId: lin("PEREZ JUAN").l.id, importe: "50901" }] }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/falta pagar \$ 50900/) });
    expect((await pagarSueldos({ fecha: "2026-12-06", cuentaId: String(caja), items: [{ lineaId: lin("PEREZ JUAN").l.id, importe: "50900" }] }, u)).ok).toBe(true);
    det = (await detallePeriodo(r2.periodoId))!;
    expect(det.filas.map((f) => f.estado)).toEqual(["PAGADO", "PARCIAL", "SOLO_BANCO"]);
    expect(det.totales.saldo.toString()).toBe("26600");
    // Caja: adelanto + dos pagos; se anulan desde Sueldos, no desde la caja
    const movs = await prisma.movimientoTesoreria.findMany({ where: { cuentaId: caja }, orderBy: { id: "asc" } });
    expect(movs.map((m) => [m.tipo, Number(m.importe)])).toEqual([["ADELANTO_SUELDO", -5000], ["PAGO_SUELDO", -80000], ["PAGO_SUELDO", -50900]]);
    expect(await anularMovimiento(movs[1].id, "x", u)).toMatchObject({ ok: false, error: expect.stringMatching(/Sueldos/) });
    expect((await anularPagoSueldo(p1.id, "error", u)).ok).toBe(true);
    expect((await anularAdelantoSueldo(ad.id, "error", u)).ok).toBe(true);
    det = (await detallePeriodo(r2.periodoId))!;
    expect(det.filas.map((f) => f.saldo.toString())).toEqual(["55000", "56600", "0"]);
    expect((await prisma.movimientoTesoreria.findMany({ where: { anulado: true } })).length).toBe(2);
    // Costo por área (sin choferes): oct + nov
    const costo = await costoSueldosPorArea(new Date("2026-10-01T00:00:00Z"), new Date("2026-11-30T00:00:00Z"));
    expect(Object.fromEntries([...costo].map(([k, v]) => [k, v.toString()]))).toEqual({ CAMPO: String(1100 + 100000 + 1100 + 105000), ADMINISTRACION: String(2000 + 50000 + 2000 + 55000) });
    // El Plus a mano no se pisa al recalcular (salvo que se pida); con un % nuevo se recalcula
    await guardarPorcentajes("2026-11", { ETA: "10" }, u);
    await recalcularPlus(r2.periodoId, false, u);
    expect((await detallePeriodo(r2.periodoId))!.filas[0].l.plus.toString()).toBe("110000");
    // Reimportar el mes: se actualizan los importes; el que tiene pagos no se puede quitar
    const sinJuan = [ENC, fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400)];
    const pv3 = await prepararImportacionSueldos(sinJuan, { archivo: "Resumen_CF_11-2026.xlsx" });
    expect(pv3.yaImportado).toBe(true);
    expect(await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-11", archivo: pv3.archivo, filas: pv3.filas }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/PEREZ JUAN/) });
    // Ficha: pasar a chofer saca al empleado de los pagos y del costo
    expect((await editarEmpleado(lin("GOMEZ ANA").l.empleadoId, { area: "TALLER", esChofer: false, cbu: "123", activo: true }, u)).ok).toBe(false);
    expect((await editarEmpleado(lin("GOMEZ ANA").l.empleadoId, { area: "TALLER", esChofer: false, cbu: "0110599520000001234567", activo: true }, u)).ok).toBe(true);
    expect((await costoSueldosPorArea(new Date("2026-11-01T00:00:00Z"), new Date("2026-11-30T00:00:00Z"))).has("TALLER")).toBe(true);
  });

  it("errores de la planilla: CUIL inválido o repetido, columnas faltantes", async () => {
    const pv = await prepararImportacionSueldos([ENC, fila("1", "X", "20123456780", "ETA", 1, 0, 0), fila("2", "Y", A, "ETA", 1, 0, 0), fila("3", "Z", A, "", 1, 0, 0)], { archivo: "Resumen_CF_11-2026.xlsx" });
    expect(pv.filas.map((f) => f.errores)).toEqual([["CUIL inválido"], [], [expect.stringMatching(/repetido/)]]);
    expect(pv.filas[2].avisos).toEqual([expect.stringMatching(/Sin gremio/)]);
    expect((await prepararImportacionSueldos([["Nombre", "CUIL"]], { archivo: "x.xlsx" })).faltantes.length).toBeGreaterThan(0);
  });
});
