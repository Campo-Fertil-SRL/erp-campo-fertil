// FB-360: adelantos de varios empleados a la vez (todos o ninguno).
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { crearAdelantosSueldo } from "@/lib/sueldos/sueldos";

describe("FB-360: adelantos masivos", () => {
  let u = 0, caja = 0, a = 0, b = 0, ch = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja sueldos", tipo: "CAJA" } })).id;
    const emp = (nombre: string, cuil: string, esChofer = false) => prisma.empleado.create({ data: { razonSocialId: rs, nombre, cuil, esChofer, area: esChofer ? "TRANSPORTE" : "CAMPO" } }).then((e) => e.id);
    a = await emp("PEREZ JUAN", "20123456786"); b = await emp("GOMEZ ANA", "27111111117"); ch = await emp("SOSA LUIS", "20222222223", true);
  });
  const comun = () => ({ fecha: "2026-11-15", periodo: "2026-11", cuentaId: String(caja), concepto: "vale" });

  it("registra uno por empleado con su movimiento de caja", async () => {
    const r = await crearAdelantosSueldo(comun(), [{ empleadoId: String(a), importe: "10000" }, { empleadoId: String(b), importe: "2500,50" }], u);
    if (!r.ok) throw new Error(r.error);
    expect(r.ids).toHaveLength(2);
    const ads = await prisma.adelantoSueldo.findMany({ orderBy: { id: "asc" } });
    expect(ads.map((x) => [x.empleadoId, Number(x.importe), x.periodo, x.concepto])).toEqual([[a, 10000, "2026-11", "vale"], [b, 2500.5, "2026-11", "vale"]]);
    const movs = await prisma.movimientoTesoreria.findMany({ where: { cuentaId: caja }, orderBy: { id: "asc" } });
    expect(movs.map((m) => Number(m.importe))).toEqual([-10000, -2500.5]);
  });

  it("si uno no se puede, no registra ninguno", async () => {
    expect(await crearAdelantosSueldo(comun(), [{ empleadoId: String(a), importe: "10000" }, { empleadoId: String(ch), importe: "5000" }], u)).toMatchObject({ ok: false, error: expect.stringMatching(/SOSA LUIS: .*choferes/) });
    expect(await crearAdelantosSueldo(comun(), [{ empleadoId: String(a), importe: "10000" }, { empleadoId: String(b), importe: "-1" }], u)).toMatchObject({ ok: false, error: expect.stringMatching(/GOMEZ ANA: importe/) });
    expect(await crearAdelantosSueldo(comun(), [{ empleadoId: String(a), importe: "1" }, { empleadoId: String(a), importe: "2" }], u)).toMatchObject({ ok: false, error: expect.stringMatching(/repetido/) });
    expect(await crearAdelantosSueldo(comun(), [], u)).toMatchObject({ ok: false });
    expect(await prisma.adelantoSueldo.count()).toBe(0);
    expect(await prisma.movimientoTesoreria.count({ where: { cuentaId: caja } })).toBe(0);
  });
});
