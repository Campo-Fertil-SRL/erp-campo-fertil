// FB-477: borrar un mes de sueldos (sin pagos hechos), con sus renglones y las cargas sociales de los choferes.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { anularPagoSueldo, borrarPeriodoSueldo, crearAdelantoSueldo, pagarSueldos } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", C = "20222222223";
const fila = (leg: string, nom: string, cuil: string, gre: string, rem: number, nor: number, ret: number) => [leg, nom, "24-May-16", cuil, gre, "X", String(rem), String(nor), String(ret), String(Math.round((rem + nor + ret) * 100) / 100)];

describe("FB-477: borrar un mes de sueldos", () => {
  let u = 0, rs = 0, caja = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja sueldos FB477", tipo: "CAJA" } })).id;
  });

  it("no se borra con pagos hechos; con los pagos anulados sí, y los adelantos quedan", async () => {
    const pv = await prepararImportacionSueldos([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 100, -200), fila("3", "SOSA LUIS", C, "TRA", 3000, 500, -600)], { archivo: "Resumen_CF_10-2026.xlsx" });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-10", archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    const per = await prisma.periodoSueldo.findFirstOrThrow({ where: { razonSocialId: rs, periodo: "2026-10" }, include: { lineas: { include: { empleado: true } } } });
    const juan = per.lineas.find((l) => l.empleado.nombre === "PEREZ JUAN")!;
    expect((await crearAdelantoSueldo({ fecha: "2026-10-15", periodo: "2026-10", cuentaId: String(caja), empleadoId: String(juan.empleadoId), importe: "100" }, u)).ok).toBe(true);
    const p = await pagarSueldos({ fecha: "2026-11-05", cuentaId: String(caja), items: [{ lineaId: juan.id, importe: "200" }] }, u);
    if (!p.ok) throw new Error(p.error);
    expect(await borrarPeriodoSueldo(per.id, u)).toMatchObject({ ok: false, error: /tiene 1 pago registrado: anulalo primero/ });
    expect(await prisma.periodoSueldo.count({ where: { id: per.id } })).toBe(1);
    expect((await anularPagoSueldo(p.id, "error de carga", u)).ok).toBe(true);
    expect(await borrarPeriodoSueldo(per.id, u)).toEqual({ ok: true, etiqueta: expect.stringMatching(/OCT26/) });
    expect([await prisma.periodoSueldo.count({ where: { id: per.id } }), await prisma.sueldoEmpleado.count({ where: { periodoId: per.id } }), await prisma.gastoFlota.count({ where: { sueldoEmpleadoId: { in: per.lineas.map((l) => l.id) } } })]).toEqual([0, 0, 0]);
    // el adelanto queda, el pago anulado también (sin su detalle), y el empleado sigue
    expect(await prisma.adelantoSueldo.count({ where: { empleadoId: juan.empleadoId, anulado: false } })).toBe(1);
    expect(await prisma.pagoSueldo.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ anulado: true });
    expect(await prisma.empleado.count({ where: { id: juan.empleadoId } })).toBe(1);
    // se puede volver a importar el mes
    expect((await confirmarImportacionSueldos({ razonSocialId: rs, periodo: "2026-10", archivo: pv.archivo, filas: pv.filas }, u)).ok).toBe(true);
    expect(await borrarPeriodoSueldo(999999, u)).toMatchObject({ ok: false });
  });
});
