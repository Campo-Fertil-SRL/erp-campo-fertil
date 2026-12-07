import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ajustarStock, consumirTx, darDeBajaStock, devolverTx, entregarATercero, ingresarStock, lotesPorArticulo, transferirStock } from "@/lib/agro/stock";
import { adminId, limpiar } from "./helpers";

const dia = (s: string) => new Date(`${s}T00:00:00Z`);

describe("FB-320: stock de insumos por lote", () => {
  let actor = 0, art = 0, dep = 0, dep2 = 0;
  beforeEach(async () => {
    await limpiar(); actor = await adminId();
    art = (await prisma.articulo.create({ data: { nombre: "Glifosato FB320", tipo: "INSUMO_AGRO", unidad: "L" } })).id;
    dep = (await prisma.deposito.upsert({ where: { nombre: "Central FB320" }, update: {}, create: { nombre: "Central FB320" } })).id;
    dep2 = (await prisma.deposito.upsert({ where: { nombre: "Campo FB320" }, update: {}, create: { nombre: "Campo FB320" } })).id;
  });
  const lotes = async (d = dep) => (await lotesPorArticulo())[`${art}-${d}`] ?? [];
  const saldo = async (d = dep) => Number((await prisma.stockArticulo.findUnique({ where: { articuloId_depositoId: { articuloId: art, depositoId: d } } }))?.cantidad ?? 0);

  it("varios lotes con su cantidad; las salidas eligen el lote", async () => {
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: dia("2026-12-01"), loteProveedor: " A-1 ", vencimiento: dia("2027-06-30") }, actor);
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "40", costoUnitario: "10", fecha: dia("2026-12-01"), loteProveedor: "B-2", vencimiento: dia("2027-03-31") }, actor);
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "10", costoUnitario: "10", fecha: dia("2026-12-01"), loteProveedor: "A-1" }, actor);
    expect(await lotes()).toEqual([{ lote: "B-2", vencimiento: "2027-03-31", cantidad: "40" }, { lote: "A-1", vencimiento: "2027-06-30", cantidad: "110" }]);
    expect(await saldo()).toBe(150);

    // Sin elegir con varios lotes: pide el lote; el lote elegido tiene que alcanzar
    await expect(prisma.$transaction((tx) => consumirTx(tx, { articuloId: art, depositoId: dep, cantidad: "5", fecha: dia("2026-12-02") }, actor))).rejects.toThrow(/elegí el lote/);
    await expect(prisma.$transaction((tx) => consumirTx(tx, { articuloId: art, depositoId: dep, cantidad: "50", fecha: dia("2026-12-02"), lote: "B-2" }, actor))).rejects.toThrow(/hay 40/);
    const r = await prisma.$transaction((tx) => consumirTx(tx, { articuloId: art, depositoId: dep, cantidad: "15", fecha: dia("2026-12-02"), lote: "B-2" }, actor));
    expect(r.costoTotal.toString()).toBe("150");
    expect((await lotes()).find((l) => l.lote === "B-2")?.cantidad).toBe("25");

    // Devolución: vuelve al mismo lote
    await prisma.$transaction((tx) => devolverTx(tx, r.movimientos[0].id, actor, "anulación"));
    expect((await lotes()).find((l) => l.lote === "B-2")?.cantidad).toBe("40");

    // Transferencia: el lote pasa al otro depósito con su vencimiento
    await transferirStock({ articuloId: art, desdeId: dep, haciaId: dep2, cantidad: "30", fecha: dia("2026-12-03"), lote: "A-1" }, actor);
    expect(await lotes(dep2)).toEqual([{ lote: "A-1", vencimiento: "2027-06-30", cantidad: "30" }]);
    expect([await saldo(), await saldo(dep2)]).toEqual([120, 30]);
    // En el depósito con un solo lote no hace falta elegir
    await darDeBajaStock({ articuloId: art, depositoId: dep2, cantidad: "5", motivo: "rotura", fecha: dia("2026-12-03") }, actor);
    expect((await lotes(dep2))[0].cantidad).toBe("25");

    // Ajuste por conteo de un lote, y un lote nuevo encontrado al contar
    await expect(ajustarStock({ articuloId: art, depositoId: dep, cantidadContada: "70", motivo: "conteo", fecha: dia("2026-12-04") }, actor)).rejects.toThrow(/qué lote/);
    await ajustarStock({ articuloId: art, depositoId: dep, cantidadContada: "70", motivo: "conteo", fecha: dia("2026-12-04"), lote: "A-1" }, actor);
    await ajustarStock({ articuloId: art, depositoId: dep, cantidadContada: "8", motivo: "apareció", fecha: dia("2026-12-04"), lote: "C-3", vencimiento: dia("2027-01-15") }, actor);
    expect((await lotes()).map((l) => [l.lote, l.cantidad])).toEqual([["C-3", "8"], ["B-2", "40"], ["A-1", "70"]]);
    expect(await saldo()).toBe(118);
    const mov = await prisma.movimientoStock.findFirstOrThrow({ where: { tipo: "AJUSTE", loteProveedor: "C-3" } });
    expect(Number(mov.cantidad)).toBe(8);
  });

  it("el stock de antes queda «sin lote» y las salidas automáticas lo usan primero", async () => {
    // Stock viejo sin lotes (como quedó antes de la migración, sin filas de lote)
    await prisma.stockArticulo.create({ data: { articuloId: art, depositoId: dep, cantidad: "20", costoPromedio: "5" } });
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "10", costoUnitario: "5", fecha: dia("2026-12-01"), loteProveedor: "X" }, actor);
    expect((await lotes()).map((l) => [l.lote, l.cantidad])).toEqual([["X", "10"], ["", "20"]]);
    // Repuestos / procesos automáticos: reparte (primero sin lote)
    const r = await prisma.$transaction((tx) => consumirTx(tx, { articuloId: art, depositoId: dep, cantidad: "25", fecha: dia("2026-12-02"), auto: true }, actor));
    expect(r.movimientos.map((m) => [m.loteProveedor, Number(m.cantidad)])).toEqual([[null, -20], ["X", -5]]);
    expect((await lotes()).map((l) => [l.lote, l.cantidad])).toEqual([["X", "5"]]);
    // Con un solo lote no hace falta elegir
    await prisma.$transaction((tx) => consumirTx(tx, { articuloId: art, depositoId: dep, cantidad: "5", fecha: dia("2026-12-02") }, actor));
    expect(await saldo()).toBe(0);
  });

  it("FB-334: entrega a un tercero: sale del lote elegido, con a quién y el remito", async () => {
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "50", costoUnitario: "10", fecha: dia("2026-12-01"), loteProveedor: "A" }, actor);
    await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "20", costoUnitario: "10", fecha: dia("2026-12-01"), loteProveedor: "B" }, actor);
    await expect(entregarATercero({ articuloId: art, depositoId: dep, cantidad: "5", destinatario: "", fecha: dia("2026-12-07"), lote: "A" }, actor)).rejects.toThrow(/a quién/);
    await expect(entregarATercero({ articuloId: art, depositoId: dep, cantidad: "5", destinatario: "Juan", fecha: dia("2026-12-07") }, actor)).rejects.toThrow(/elegí el lote/);
    await entregarATercero({ articuloId: art, depositoId: dep, cantidad: "15", destinatario: " Agro  Juan SA ", comprobante: "R-0001-123", observaciones: "venta", fecha: dia("2026-12-07"), lote: "B" }, actor);
    const m = await prisma.movimientoStock.findFirstOrThrow({ where: { tipo: "ENTREGA" } });
    expect([Number(m.cantidad), m.loteProveedor, m.comprobante, m.observaciones, Number(m.costoTotal)]).toEqual([-15, "B", "R-0001-123", "Entrega a Agro Juan SA · venta", 150]);
    expect((await lotes()).find((l) => l.lote === "B")?.cantidad).toBe("5");
    expect(await saldo()).toBe(55);
  });
});
