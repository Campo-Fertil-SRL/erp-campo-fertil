import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularAdelanto } from "@/lib/liquidaciones";
import { anularPagoChofer, crearAjuste, crearPagoChofer, extractoChofer, pendientesDePago } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-087: pagar más de lo elegido deja saldo en contra del chofer para el próximo pago", () => {
  it("la diferencia queda como adelanto pendiente y se descuenta después", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    const aj1 = await crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "Sueldo", importe: "100000" }, actor);
    const base = { choferId: ch, fecha: d("2026-10-05"), medio: "Transferencia", ajusteIds: [aj1], liquidacionIds: [], adelantoIds: [] };
    // Menos que lo elegido: no
    await expect(crearPagoChofer({ ...base, montoPagado: "0" }, actor)).rejects.toThrow(/mayor a cero/);
    const p1 = await crearPagoChofer({ ...base, montoPagado: "130000" }, actor);
    const pago1 = await prisma.pagoChofer.findUniqueOrThrow({ where: { id: p1 }, include: { items: true } });
    expect(pago1.total.toString()).toBe("130000");
    expect(pago1.items.map((i) => [i.tipo, i.importe.toString()])).toEqual([["AJUSTE", "100000"], ["A_CUENTA", "30000"]]);
    const cc = await extractoChofer(ch);
    expect(cc.saldo.toString()).toBe("-30000");
    expect(cc.movimientos.map((m) => [m.tipo, m.importe.toString()])).toEqual([["AJUSTE_FAVOR", "100000"], ["ADELANTO", "-30000"], ["PAGO", "-100000"]]);
    const pend = await pendientesDePago(ch);
    expect(pend.adelantos.map((a) => a.importe.toString())).toEqual(["30000"]);
    const adId = pend.adelantos[0].id;
    await expect(anularAdelanto(adId, actor, "x")).rejects.toThrow(/orden de pago/);

    // Próximo pago: se descuenta lo pagado de más
    const aj2 = await crearAjuste({ choferId: ch, fecha: d("2026-11-01"), tipo: "A_FAVOR", concepto: "Sueldo", importe: "50000" }, actor);
    const p2 = await crearPagoChofer({ choferId: ch, fecha: d("2026-11-05"), medio: "Efectivo", ajusteIds: [aj2], liquidacionIds: [], adelantoIds: [adId] }, actor);
    expect((await prisma.pagoChofer.findUniqueOrThrow({ where: { id: p2 } })).total.toString()).toBe("20000");
    expect((await extractoChofer(ch)).saldo.toString()).toBe("0");

    // La primera orden no se anula mientras su diferencia esté descontada en la segunda
    await expect(anularPagoChofer(p1, "error", actor)).rejects.toThrow(/anulá esa primero/);
    await anularPagoChofer(p2, "error", actor);
    await anularPagoChofer(p1, "error", actor);
    expect((await prisma.adelantoChofer.findUniqueOrThrow({ where: { id: adId } })).anulado).toBe(true);
    expect((await extractoChofer(ch)).saldo.toString()).toBe("150000");
  });

  it("sin monto pagado (o igual) funciona como siempre", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Ana", apellido: "Gómez", dni: "20333444" } })).id;
    const aj = await crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "x", importe: "1000" }, actor);
    const p = await crearPagoChofer({ choferId: ch, fecha: d("2026-10-05"), medio: "Efectivo", ajusteIds: [aj], liquidacionIds: [], adelantoIds: [], montoPagado: "1000" }, actor);
    expect((await prisma.pagoChofer.findUniqueOrThrow({ where: { id: p }, include: { items: true } })).items).toHaveLength(1);
    expect((await prisma.adelantoChofer.count())).toBe(0);
  });
});
