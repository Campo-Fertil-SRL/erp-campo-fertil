import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularPagoChofer, crearAjuste, crearPagoChofer, extractoChofer } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-111: pago a chofer con varios medios (cheque + efectivo)", () => {
  it("cada medio con su importe y su caja o banco; lo pagado es la suma", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    const banco = (await prisma.cuentaTesoreria.create({ data: { nombre: "Banco", tipo: "BANCO" } })).id;
    const caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja", tipo: "CAJA" } })).id;
    const aj = await crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "Sueldo", importe: "100000" }, actor);
    const base = { choferId: ch, fecha: d("2026-10-05"), medio: "", ajusteIds: [aj], liquidacionIds: [], adelantoIds: [] };
    await expect(crearPagoChofer({ ...base, medios: [{ medio: "Cheque", importe: "70000" }, { medio: "Efectivo", importe: "0" }] }, actor)).rejects.toThrow(/mayor a cero/);
    await expect(crearPagoChofer({ ...base, montoPagado: "90000", medios: [{ medio: "Cheque", importe: "70000" }, { medio: "Efectivo", importe: "30000" }] }, actor)).rejects.toThrow(/coincidir/);
    const id = await crearPagoChofer({ ...base, medios: [{ medio: "Cheque", importe: "70000", cuentaId: banco, referencia: "12345" }, { medio: "Efectivo", importe: "30000", cuentaId: caja }] }, actor);
    const p = await prisma.pagoChofer.findUniqueOrThrow({ where: { id }, include: { medios: { orderBy: { id: "asc" } }, movimientos: { orderBy: { id: "asc" } } } });
    expect([p.medio, p.total.toString(), p.cuentaId]).toEqual(["Cheque + Efectivo", "100000", null]);
    expect(p.medios.map((m) => [m.medio, m.importe.toString(), m.cuentaId, m.referencia])).toEqual([["Cheque", "70000", banco, "12345"], ["Efectivo", "30000", caja, null]]);
    expect(p.movimientos.map((m) => [m.cuentaId, m.importe.toString(), m.referencia])).toEqual([[banco, "-70000", "Cheque N° 12345"], [caja, "-30000", "Efectivo"]]);
    expect((await extractoChofer(ch)).saldo.toString()).toBe("0");
    // Anular la orden anula los dos movimientos
    await anularPagoChofer(id, "error", actor);
    expect(await prisma.movimientoTesoreria.count({ where: { pagoChoferId: id, anulado: false } })).toBe(0);
  });

  it("un solo medio sin importe paga el monto pagado (como siempre)", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Ana", apellido: "Gómez", dni: "20333444" } })).id;
    const aj = await crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "x", importe: "1000" }, actor);
    const id = await crearPagoChofer({ choferId: ch, fecha: d("2026-10-05"), medio: "", ajusteIds: [aj], liquidacionIds: [], adelantoIds: [], medios: [{ medio: "Efectivo", importe: "", referencia: "" }] }, actor);
    const p = await prisma.pagoChofer.findUniqueOrThrow({ where: { id }, include: { medios: true } });
    expect([p.medio, p.total.toString(), p.medios.map((m) => [m.medio, m.importe.toString()])]).toEqual(["Efectivo", "1000", [["Efectivo", "1000"]]]);
  });
});
