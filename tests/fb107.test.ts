import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularAjuste, anularPagoChofer, crearAjuste, crearPagoChofer, extractoChofer, pendientesDePago } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-107: pagar menos de lo elegido deja lo que falta pendiente, como ajuste a favor", () => {
  it("lo que falta sale de lo último elegido y queda para el próximo pago", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    const a1 = await crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "Sueldo sept", importe: "100000", imputacion: "LIQUIDACION" }, actor);
    const a2 = await crearAjuste({ choferId: ch, fecha: d("2026-10-10"), tipo: "A_FAVOR", concepto: "Viáticos", importe: "30000", imputacion: "GASTO_VIAJE" }, actor);
    const base = { choferId: ch, fecha: d("2026-10-15"), medio: "Transferencia", ajusteIds: [a1, a2], liquidacionIds: [], adelantoIds: [] };
    await expect(crearPagoChofer({ ...base, montoPagado: "0" }, actor)).rejects.toThrow(/mayor a cero/);
    const p = await crearPagoChofer({ ...base, montoPagado: "90000" }, actor);
    const pago = await prisma.pagoChofer.findUniqueOrThrow({ where: { id: p }, include: { items: { orderBy: { id: "asc" } } } });
    expect(pago.total.toString()).toBe("90000");
    expect(pago.items.map((i) => [i.tipo, i.importe.toString()])).toEqual([["AJUSTE", "100000"], ["AJUSTE", "30000"], ["PENDIENTE", "-40000"]]);
    // Toma los 30.000 del último y 10.000 del anterior
    const pend = await pendientesDePago(ch);
    expect(pend.ajustes).toHaveLength(1);
    const aj = pend.ajustes[0];
    expect([aj.tipo, aj.importe.toString(), aj.imputacion]).toEqual(["A_FAVOR", "40000", "NINGUNA"]);
    expect(aj.concepto).toMatch(/^Pendiente de la orden de pago/);
    expect(aj.concepto).toContain("de $");
    expect((await extractoChofer(ch)).saldo.toString()).toBe("40000");
    await expect(anularAjuste(aj.id, "x", actor)).rejects.toThrow(/anulá esa orden/);

    // Próximo pago: se paga lo pendiente; la primera orden no se anula mientras tanto
    const p2 = await crearPagoChofer({ choferId: ch, fecha: d("2026-11-01"), medio: "Efectivo", ajusteIds: [aj.id], liquidacionIds: [], adelantoIds: [] }, actor);
    expect((await extractoChofer(ch)).saldo.toString()).toBe("0");
    await expect(anularPagoChofer(p, "error", actor)).rejects.toThrow(/anulá esa primero/);
    await anularPagoChofer(p2, "error", actor);
    await anularPagoChofer(p, "error", actor);
    expect((await prisma.ajusteChofer.findUniqueOrThrow({ where: { id: aj.id } })).anulado).toBe(true);
    expect((await extractoChofer(ch)).saldo.toString()).toBe("130000");
    expect((await pendientesDePago(ch)).ajustes.map((x) => x.id).sort()).toEqual([a1, a2].sort());
  });

  it("FB-187: con una liquidación en la orden, la descripción nombra solo la última liquidación", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Ana", apellido: "Gómez", dni: "20333444" } })).id;
    const l1 = await prisma.liquidacion.create({ data: { numero: 36, choferId: ch, desde: d("2026-09-01"), hasta: d("2026-09-30"), total: "100000", estado: "APROBADA" } });
    const l2 = await prisma.liquidacion.create({ data: { numero: 37, choferId: ch, desde: d("2026-10-01"), hasta: d("2026-10-31"), total: "200000", estado: "APROBADA" } });
    const a1 = await crearAjuste({ choferId: ch, fecha: d("2026-10-05"), tipo: "A_FAVOR", concepto: "Viáticos", importe: "5000", imputacion: "GASTO_VIAJE" }, actor);
    await crearPagoChofer({ choferId: ch, fecha: d("2026-11-05"), medio: "Transferencia", ajusteIds: [a1], liquidacionIds: [l1.id, l2.id], adelantoIds: [], montoPagado: "150000" }, actor);
    const aj = (await pendientesDePago(ch)).ajustes[0];
    expect(aj.importe.toString()).toBe("155000");
    expect(aj.concepto).toBe("Pendiente de la liquidación L-00037 (orden de pago OPC-00001)");
  });
});
