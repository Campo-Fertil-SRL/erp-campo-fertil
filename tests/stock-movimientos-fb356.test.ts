// FB-356: movimientos de stock de varios productos a la vez (todo o nada).
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { darDeBajaStock, entregarATercero, ingresarStock, movimientosEnLote, transferirStock, ajustarStock } from "@/lib/agro/stock";

describe("FB-356: movimientos de varios productos a la vez", () => {
  let u = 0, d1 = 0, d2 = 0, a = 0, b = 0;
  const saldo = async (art: number, dep: number) => Number((await prisma.stockArticulo.findUnique({ where: { articuloId_depositoId: { articuloId: art, depositoId: dep } } }))?.cantidad ?? 0);
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    d1 = (await prisma.deposito.upsert({ where: { nombre: "Dep A FB356" }, update: {}, create: { nombre: "Dep A FB356" } })).id;
    d2 = (await prisma.deposito.upsert({ where: { nombre: "Dep B FB356" }, update: {}, create: { nombre: "Dep B FB356" } })).id;
    a = (await prisma.articulo.create({ data: { nombre: "Glifo FB356", tipo: "INSUMO_AGRO", unidad: "L" } })).id;
    b = (await prisma.articulo.create({ data: { nombre: "Urea FB356", tipo: "INSUMO_AGRO", unidad: "KG" } })).id;
    const f = new Date("2026-12-01T00:00:00Z");
    await ingresarStock({ articuloId: a, depositoId: d1, cantidad: "100", costoUnitario: "10", fecha: f }, u);
    await ingresarStock({ articuloId: b, depositoId: d1, cantidad: "50", costoUnitario: "5", fecha: f }, u);
  });

  it("si un renglón falla no se registra ninguno; si están bien, todos", async () => {
    const f = new Date("2026-12-02T00:00:00Z");
    const tr = (cantidades: [number, string][]) => movimientosEnLote(cantidades, ([art, cant], tx) => transferirStock({ articuloId: art, desdeId: d1, haciaId: d2, cantidad: cant, fecha: f }, u, tx));
    expect(await tr([[a, "30"], [b, "80"]])).toMatchObject({ ok: false, error: expect.stringMatching(/^Renglón 2: Stock insuficiente/) });
    expect([await saldo(a, d1), await saldo(a, d2), await saldo(b, d1)]).toEqual([100, 0, 50]);
    expect(await tr([[a, "30"], [b, "20"]])).toEqual({ ok: true, cantidad: 2 });
    expect([await saldo(a, d1), await saldo(a, d2), await saldo(b, d1), await saldo(b, d2)]).toEqual([70, 30, 30, 20]);
    // Baja, entrega y ajuste también de a varios
    expect(await movimientosEnLote([a, b], (art, tx) => darDeBajaStock({ articuloId: art, depositoId: d1, cantidad: "5", motivo: "rotura", fecha: f }, u, tx))).toEqual({ ok: true, cantidad: 2 });
    expect(await movimientosEnLote([a, b], (art, tx) => entregarATercero({ articuloId: art, depositoId: d1, cantidad: "5", destinatario: "Juan", fecha: f, tipoEntrega: "CANJE" }, u, tx))).toEqual({ ok: true, cantidad: 2 });
    // FB-357: queda el tipo de entrega (venta, canje o pesificación)
    const ent = await prisma.movimientoStock.findMany({ where: { tipo: "ENTREGA" } });
    expect(ent.map((m) => [m.tipoEntrega, m.observaciones])).toEqual([["CANJE", "Canje: entrega a Juan"], ["CANJE", "Canje: entrega a Juan"]]);
    await expect(entregarATercero({ articuloId: a, depositoId: d1, cantidad: "1", destinatario: "X", fecha: f, tipoEntrega: "REGALO" }, u)).rejects.toThrow(/inválido/);
    expect(await movimientosEnLote([[a, "50"], [b, "10"]] as [number, string][], ([art, c], tx) => ajustarStock({ articuloId: art, depositoId: d1, cantidadContada: c, motivo: "conteo", fecha: f }, u, tx))).toEqual({ ok: true, cantidad: 2 });
    expect([await saldo(a, d1), await saldo(b, d1)]).toEqual([50, 10]);
    expect(await movimientosEnLote([], async () => null)).toMatchObject({ ok: false });
  });
});
