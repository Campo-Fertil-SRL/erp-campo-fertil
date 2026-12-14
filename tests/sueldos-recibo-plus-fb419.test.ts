// FB-419: adelantos y pagos sobre el recibo o sobre el Plus; lo que falta de cada uno y el archivo del banco de cada pago.
import { beforeEach, describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { cargarPlus, crearAdelantoSueldo, desgloseLinea, detallePeriodo, pagarSueldos } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco, armarArchivoPago } from "@/lib/sueldos/archivoBanco";

const CBU = "0110599520000001234567";

describe("FB-419: recibo y Plus por separado", () => {
  it("desglose: adelantos de cada parte, pagos anteriores primero al recibo", () => {
    const l = { neto: "1000000", plus: "200000", ajustePlus: "0", soloBanco: false };
    const x = desgloseLinea(l, [{ importe: "100000", sobre: "RECIBO" }, { importe: "50000", sobre: "PLUS" }], [{ importe: "950000", concepto: null }]);
    expect([x.recibo.aPagar, x.recibo.saldo, x.plus.aPagar, x.plus.saldo, x.saldo].map(Number)).toEqual([900000, 0, 150000, 100000, 100000]);
    // Un adelanto sobre el Plus que lo supera pasa al recibo
    const y = desgloseLinea(l, [{ importe: "250000", sobre: "PLUS" }], []);
    expect([y.recibo.aPagar, y.plus.aPagar].map(Number)).toEqual([950000, 0]);
  });

  it("adelanto sobre el total del mes: se reparte en proporción entre recibo y Plus", () => {
    const x = desgloseLinea({ neto: "800000", plus: "200000", ajustePlus: "0", soloBanco: false }, [{ importe: "100000", sobre: "AMBOS" }], []);
    expect([x.recibo.adelantos, x.plus.adelantos, x.saldo].map(Number)).toEqual([80000, 20000, 900000]);
  });

  let u = 0, caja = 0, lineaId = 0, periodoId = 0, empId = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    const rs = await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: {}, create: { nombre: "Campo Fértil SRL" } });
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Cresium", tipo: "BANCO" } })).id;
    const e = await prisma.empleado.create({ data: { razonSocialId: rs.id, nombre: "PEREZ JUAN", cuil: "20123456786", area: "CAMPO", cbu: CBU, cobraPlus: true } as never });
    empId = e.id;
    const per = await prisma.periodoSueldo.create({ data: { razonSocialId: rs.id, periodo: "2026-11" } });
    periodoId = per.id;
    lineaId = (await prisma.sueldoEmpleado.create({ data: { periodoId: per.id, empleadoId: e.id, remunerativo: "1000000", noRemunerativo: "0", retenciones: "0", neto: "1000000" } })).id;
    expect((await cargarPlus(lineaId, "200000", u)).ok).toBe(true);
  });

  it("adelanto sobre el Plus, pago del 50 % del recibo, archivo del pago y lo que falta", async () => {
    expect(await crearAdelantoSueldo({ empleadoId: String(empId), fecha: "2026-11-10", periodo: "2026-11", importe: "250000", cuentaId: String(caja), sobre: "PLUS" }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/del Plus/) });
    expect((await crearAdelantoSueldo({ empleadoId: String(empId), fecha: "2026-11-10", periodo: "2026-11", importe: "50000", cuentaId: String(caja), sobre: "PLUS" }, u)).ok).toBe(true);
    // Sobre el total del mes: hasta lo que falta de los dos (1.200.000 − 50.000)
    expect(await crearAdelantoSueldo({ empleadoId: String(empId), fecha: "2026-11-10", periodo: "2026-11", importe: "1150001", cuentaId: String(caja), sobre: "AMBOS" }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/recibo \+ Plus/) });
    // 50 % del recibo
    expect(await pagarSueldos({ fecha: "2026-12-01", cuentaId: String(caja), sobre: "RECIBO", items: [{ lineaId, importe: "1000001" }] }, u)).toMatchObject({ ok: false, error: expect.stringMatching(/del recibo/) });
    const p = await pagarSueldos({ fecha: "2026-12-01", cuentaId: String(caja), sobre: "RECIBO", items: [{ lineaId, importe: "500000" }] }, u);
    if (!p.ok) throw new Error(p.error);
    const pago = await prisma.pagoSueldo.findUniqueOrThrow({ where: { id: p.id }, include: { items: { include: { sueldoEmpleado: { include: { empleado: true } } } } } });
    const items = pago.items.map((i) => ({ importe: i.importe, concepto: i.concepto, empleado: i.sueldoEmpleado.empleado }));
    expect(armarArchivoPago(items, "2026-11", "recibo").renglones.map((r) => [r[0], r[1], r[2]])).toEqual([[CBU, "500.000,00", "Haberes"]]);
    expect(armarArchivoPago(items, "2026-11", "plus").renglones).toEqual([]);
    // Lo que falta: recibo 500.000, Plus 150.000 (200.000 − 50.000 de adelanto)
    let det = (await detallePeriodo(periodoId))!;
    expect([det.filas[0].pendiente.recibo, det.filas[0].pendiente.plus, det.filas[0].saldo].map(Number)).toEqual([500000, 150000, 650000]);
    expect(armarArchivoBanco(det.filas, "2026-11", "recibo").renglones.map((r) => r[1])).toEqual(["500.000,00"]);
    expect(armarArchivoBanco(det.filas, "2026-11", "plus").renglones.map((r) => r[1])).toEqual(["150.000,00"]);
    // Recibo + Plus: se reparte en proporción a lo que falta de cada uno
    const p2 = await pagarSueldos({ fecha: "2026-12-02", cuentaId: String(caja), sobre: "AMBOS", items: [{ lineaId, importe: "325000" }] }, u);
    if (!p2.ok) throw new Error(p2.error);
    const it2 = await prisma.pagoSueldoItem.findMany({ where: { pagoId: p2.id }, orderBy: { id: "asc" } });
    expect(it2.map((i) => [i.concepto, Number(i.importe)])).toEqual([["RECIBO", 250000], ["PLUS", 75000]]);
    // Solo el Plus: lo que queda
    expect((await pagarSueldos({ fecha: "2026-12-03", cuentaId: String(caja), sobre: "PLUS", items: [{ lineaId, importe: "75000" }] }, u)).ok).toBe(true);
    det = (await detallePeriodo(periodoId))!;
    expect([det.filas[0].pendiente.recibo, det.filas[0].pendiente.plus].map((x) => new Decimal(x).toNumber())).toEqual([250000, 0]);
  });
});
