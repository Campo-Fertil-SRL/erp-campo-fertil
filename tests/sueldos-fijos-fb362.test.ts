// FB-362: sueldos fijos (sin recibo): se agregan solos a cada mes importado; algunos cobran Plus y otros no.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { actualizarSueldosFijos, cargarPlus, crearAdelantosSueldo, crearEmpleadoFijo, detallePeriodo, editarEmpleado, pagarSueldos } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco } from "@/lib/sueldos/archivoBanco";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", F1 = "27111111117", F2 = "20222222223";
const CBU = "0110012345678901234567";

describe("FB-362: sueldos fijos", () => {
  let u = 0, rs = 0, caja = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja", tipo: "CAJA" } })).id;
  });
  const importar = async (periodo: string) => {
    const pv = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "1000", "0", "-100", "900"]], { archivo: `Resumen_CF_${periodo.slice(5)}-${periodo.slice(0, 4)}.xlsx` });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo, archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    return r.periodoId;
  };

  it("se agregan al importar, con o sin Plus, van al archivo del banco y se actualizan si cambia el monto", async () => {
    expect(await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "Gerente Uno", cuil: F1, area: "ADMINISTRACION", sueldoFijo: "2.000.000", cobraPlus: false, cbu: CBU }, u)).toMatchObject({ ok: true });
    const f2 = await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "Director Dos", cuil: F2, area: "ADMINISTRACION", sueldoFijo: "1500000", cobraPlus: true }, u);
    if (!f2.ok) throw new Error(f2.error);
    expect(await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "x", cuil: F2, area: "ADMINISTRACION", sueldoFijo: "1", cobraPlus: true }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/Ya hay/) });
    const per = await importar("2026-11");
    let det = (await detallePeriodo(per))!;
    expect(det.filas.map((f) => [f.l.empleado.nombre, f.l.neto.toString(), f.l.sinRecibo])).toEqual([["PEREZ JUAN", "900", false], ["DIRECTOR DOS", "1500000", true], ["GERENTE UNO", "2000000", true]]);
    // Plus: el que no cobra Plus no se puede cargar; el otro sí
    const lin = (n: string) => det.filas.find((f) => f.l.empleado.nombre === n)!.l;
    expect(await cargarPlus(lin("GERENTE UNO").id, "1000", u)).toMatchObject({ ok: false, error: expect.stringMatching(/no cobra Plus/) });
    expect((await cargarPlus(lin("DIRECTOR DOS").id, "1000", u)).ok).toBe(true);
    // Archivo del banco (recibo): va el que tiene CBU
    det = (await detallePeriodo(per))!;
    expect(armarArchivoBanco(det.filas, "2026-11", "recibo").renglones.map((r) => [r[0], r[1]])).toEqual([[CBU, "2.000.000,00"]]);
    // Reimportar no los quita
    await importar("2026-11");
    expect((await detallePeriodo(per))!.filas).toHaveLength(3);
    // Cambia el monto del gerente: con «Actualizar sueldos fijos» toma el nuevo; al director (ya pagado) no se le toca
    const ger = lin("GERENTE UNO").empleadoId;
    expect((await pagarSueldos({ fecha: "2026-12-01", cuentaId: String(caja), items: [{ lineaId: lin("DIRECTOR DOS").id, importe: "1000" }] }, u)).ok).toBe(true);
    expect((await editarEmpleado(ger, { area: "ADMINISTRACION", esChofer: false, activo: true, sueldoFijo: "2200000", cobraPlus: false }, u)).ok).toBe(true);
    expect((await editarEmpleado(f2.id, { area: "ADMINISTRACION", esChofer: false, activo: true, sueldoFijo: "9", cobraPlus: true }, u)).ok).toBe(true);
    expect(await actualizarSueldosFijos(per, u)).toEqual({ ok: true, cantidad: 2 });
    det = (await detallePeriodo(per))!;
    expect(det.filas.map((f) => [f.l.empleado.nombre, f.l.neto.toString()])).toEqual([["PEREZ JUAN", "900"], ["DIRECTOR DOS", "1500000"], ["GERENTE UNO", "2200000"]]);
    // Si deja de tener sueldo fijo y no tiene pagos, sale del mes
    expect((await editarEmpleado(ger, { area: "ADMINISTRACION", esChofer: false, activo: true, sueldoFijo: "", cobraPlus: false }, u)).ok).toBe(true);
    await actualizarSueldosFijos(per, u);
    expect((await detallePeriodo(per))!.filas.map((f) => f.l.empleado.nombre)).toEqual(["PEREZ JUAN", "DIRECTOR DOS"]);
  });
  it("FB-448: pagos y adelantos sin caja: se registran, sin movimiento de tesorería", async () => {
    const pid = await importar("2026-11");
    const l = (await prisma.sueldoEmpleado.findFirstOrThrow({ where: { periodoId: pid } }));
    expect(await crearAdelantosSueldo({ fecha: "2026-11-10", periodo: "2026-11", cuentaId: "" }, [{ empleadoId: String(l.empleadoId), importe: "100" }], u)).toMatchObject({ ok: true });
    expect(await pagarSueldos({ fecha: "2026-12-01", cuentaId: "", items: [{ lineaId: l.id, importe: "500" }] }, u)).toMatchObject({ ok: true });
    expect(await prisma.pagoSueldo.findFirstOrThrow()).toMatchObject({ cuentaId: null });
    expect(await prisma.adelantoSueldo.findFirstOrThrow()).toMatchObject({ cuentaId: null });
    expect(await prisma.movimientoTesoreria.count()).toBe(0);
    // Con caja, como siempre
    expect(await pagarSueldos({ fecha: "2026-12-02", cuentaId: String(caja), items: [{ lineaId: l.id, importe: "100" }] }, u)).toMatchObject({ ok: true });
    expect(await prisma.movimientoTesoreria.count()).toBe(1);
  });

  it("FB-447: alta a mano de un empleado con recibo (L1): sin sueldo fijo, y al importar el resumen se completa (no se duplica)", async () => {
    const r = await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "Perez Juan", cuil: A, area: "CAMPO", sueldoFijo: "", cobraPlus: false, conRecibo: true, fechaIngreso: "2026-12-01", esChofer: false }, u);
    if (!r.ok) throw new Error(r.error);
    expect(await prisma.empleado.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ sueldoFijo: null, soloPlus: false, equivalenteAId: null, fechaIngreso: new Date("2026-12-01T00:00:00Z") });
    await importar("2026-12");
    expect(await prisma.empleado.count({ where: { cuil: A } })).toBe(1);
  });
});

describe("FB-376/377: centro de costo y empleados que cobran solo el Plus (L2)", () => {
  it("el de solo Plus se agrega al mes con neto 0 y su Plus; centro de costo por empleado", async () => {
    const { asignarCentroCosto } = await import("@/lib/sueldos/sueldos");
    await limpiar();
    const u = await adminId();
    const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    await prisma.centroCosto.upsert({ where: { codigo: "ADM367" }, update: { activo: true }, create: { codigo: "ADM367", nombre: "Administración", area: "ADMINISTRACION" } });
    expect(await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "Solo Plus", cuil: F1, area: "CAMPO", sueldoFijo: "", cobraPlus: false, soloPlus: true, centroCosto: "ADM367" }, u)).toMatchObject({ ok: true });
    const e = await prisma.empleado.findFirstOrThrow({ where: { cuil: F1 } });
    expect([e.soloPlus, e.cobraPlus, e.sueldoFijo, e.centroCosto]).toEqual([true, true, null, "ADM367"]);
    await prisma.empleado.update({ where: { id: e.id }, data: { plusBase: 50000, plusBasePeriodo: "2026-10" } });
    const pv = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "1000", "0", "-100", "900"]], { archivo: "Resumen_CF_11-2026.xlsx" });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-11", archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    const f = (await detallePeriodo(r.periodoId))!.filas.find((x) => x.l.empleadoId === e.id)!;
    expect([f.l.neto.toString(), f.l.plus.toString(), f.l.sinRecibo, f.aPagar.toString()]).toEqual(["0", "50000", true, "50000"]);
    expect((await asignarCentroCosto([e.id], null, u)).ok).toBe(true);
    expect(await asignarCentroCosto([e.id], "NOEXISTE", u)).toMatchObject({ ok: false });
    expect((await prisma.empleado.findUniqueOrThrow({ where: { id: e.id } })).centroCosto).toBeNull();
  });
});

describe("FB-380: sueldo equivalente al de otro empleado", () => {
  it("toma el neto del otro (aunque su recibo se importe después), se cambia a mano, y por L2 va al Plus sin cargas", async () => {
    const { cargarNetoLinea, costoLinea } = await import("@/lib/sueldos/sueldos");
    await limpiar();
    const u = await adminId();
    const cf = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    const jn = (await prisma.razonSocial.upsert({ where: { nombre: "Neifer Jorge" }, update: { activo: true }, create: { nombre: "Neifer Jorge" } })).id;
    const ref = await prisma.empleado.create({ data: { razonSocialId: cf, nombre: "PEREZ JUAN", cuil: A, area: "CAMPO", legajo: "1" } });
    expect((await crearEmpleadoFijo({ razonSocialId: String(jn), nombre: "Equiv", cuil: F1, area: "CAMPO", sueldoFijo: "", cobraPlus: true, equivalenteAId: String(ref.id) }, u)).ok).toBe(true);
    expect((await crearEmpleadoFijo({ razonSocialId: String(jn), nombre: "Equiv L2", cuil: F2, area: "CAMPO", sueldoFijo: "", cobraPlus: true, equivalenteAId: String(ref.id), soloPlus: true }, u)).ok).toBe(true);
    // Primero se importa JN (el de referencia todavía no): neto 0
    const imp = async (rs: number, sigla: string, filas: string[][]) => {
      const pv = await prepararImportacionSueldos([ENC, ...filas], { archivo: `Resumen_${sigla}_11-2026.xlsx`, razonSocialId: rs });
      const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-11", archivo: pv.archivo, filas: pv.filas }, u);
      if (!r.ok) throw new Error(r.error);
      return r.periodoId;
    };
    const pjn = await imp(jn, "JN", [["9", "OTRO JN", "24-May-16", "20333333334", "ETA", "X", "500", "0", "-50", "450"]]);
    let det = (await detallePeriodo(pjn))!;
    const linea = (n: string) => det.filas.find((f) => f.l.empleado.nombre === n.toUpperCase())!.l;
    expect([linea("Equiv").neto.toString(), linea("Equiv L2").neto.toString()]).toEqual(["0", "0"]);
    // Se importa CF con el de referencia: los equivalentes toman 900
    await imp(cf, "CF", [["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "1000", "0", "-100", "900"]]);
    det = (await detallePeriodo(pjn))!;
    expect([linea("Equiv").neto.toString(), linea("Equiv L2").neto.toString(), linea("Equiv L2").plus.toString()]).toEqual(["900", "0", "900"]);
    expect(costoLinea(linea("Equiv L2")).toString()).toBe("900"); // L2: sin cargas sociales
    // A mano: queda fijo y no se pisa al reimportar
    expect((await cargarNetoLinea(linea("Equiv").id, "1.234", u)).ok).toBe(true);
    await imp(cf, "CF", [["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "2000", "0", "-100", "1900"]]);
    det = (await detallePeriodo(pjn))!;
    expect([linea("Equiv").neto.toString(), linea("Equiv").netoManual, linea("Equiv L2").plus.toString()]).toEqual(["1234", true, "1900"]);
    expect(await cargarNetoLinea(det.filas.find((f) => !f.l.sinRecibo)!.l.id, "1", u)).toMatchObject({ ok: false });
  });
});
