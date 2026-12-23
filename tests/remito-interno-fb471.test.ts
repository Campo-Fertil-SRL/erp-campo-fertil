// FB-471: talonario de remito interno por depósito (transferencias y entregas a terceros) y remito de terceros en las labores.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { entregarATercero, ingresarStock, movimientosEnLote, remitosPorDeposito, transferirStock, darDeBajaStock } from "@/lib/agro/stock";

describe("FB-471: remito interno de insumos", () => {
  let u = 0, villaguay = 0, campo = 0, sinTalonario = 0, a = 0, b = 0;
  const f = new Date("2026-12-23T00:00:00Z");
  const proximo = async (id: number) => (await prisma.deposito.findUniqueOrThrow({ where: { id } })).remitoProximo;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    villaguay = (await prisma.deposito.upsert({ where: { nombre: "Villaguay FB471" }, update: { remitoPtoVenta: 2, remitoProximo: 10679 }, create: { nombre: "Villaguay FB471", remitoPtoVenta: 2, remitoProximo: 10679 } })).id;
    campo = (await prisma.deposito.upsert({ where: { nombre: "Campo FB471" }, update: {}, create: { nombre: "Campo FB471" } })).id;
    sinTalonario = campo;
    a = (await prisma.articulo.create({ data: { nombre: "Glifo FB471", tipo: "INSUMO_AGRO", unidad: "L" } })).id;
    b = (await prisma.articulo.create({ data: { nombre: "Urea FB471", tipo: "INSUMO_AGRO", unidad: "KG" } })).id;
    for (const [art, dep] of [[a, villaguay], [b, villaguay], [a, campo]]) await ingresarStock({ articuloId: art, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: f }, u);
  });

  it("cada transferencia y cada entrega toma el número siguiente del talonario del depósito de donde sale (uno por registro)", async () => {
    const r1 = remitosPorDeposito();
    expect(await movimientosEnLote([a, b], async (art, tx) => transferirStock({ articuloId: art, desdeId: villaguay, haciaId: campo, cantidad: "10", fecha: f, remitoInterno: await r1.tomar(tx, villaguay) }, u, tx))).toEqual({ ok: true, cantidad: 2 });
    expect(r1.numeros()).toEqual(["2-10679"]);
    // las dos patas de la transferencia y los dos productos llevan el mismo remito
    expect((await prisma.movimientoStock.findMany({ where: { tipo: "TRANSFERENCIA" } })).map((m) => m.remitoInterno)).toEqual(["2-10679", "2-10679", "2-10679", "2-10679"]);
    const r2 = remitosPorDeposito();
    expect(await movimientosEnLote([a], async (art, tx) => entregarATercero({ articuloId: art, depositoId: villaguay, cantidad: "5", destinatario: "Juan", fecha: f, tipoEntrega: "VENTA", remitoInterno: await r2.tomar(tx, villaguay) }, u, tx))).toEqual({ ok: true, cantidad: 1 });
    expect((await prisma.movimientoStock.findFirstOrThrow({ where: { tipo: "ENTREGA" } })).remitoInterno).toBe("2-10680");
    expect(await proximo(villaguay)).toBe(10681);
  });

  it("si el registro no se hace, el número no se gasta; sin talonario no hay número", async () => {
    const r = remitosPorDeposito();
    expect(await movimientosEnLote([[a, "10"], [b, "500"]] as [number, string][], async ([art, c], tx) => entregarATercero({ articuloId: art, depositoId: villaguay, cantidad: c, destinatario: "Juan", fecha: f, remitoInterno: await r.tomar(tx, villaguay) }, u, tx))).toMatchObject({ ok: false });
    expect(await proximo(villaguay)).toBe(10679);
    const s = remitosPorDeposito();
    expect(await movimientosEnLote([a], async (art, tx) => entregarATercero({ articuloId: art, depositoId: sinTalonario, cantidad: "1", destinatario: "Juan", fecha: f, remitoInterno: await s.tomar(tx, sinTalonario) }, u, tx))).toEqual({ ok: true, cantidad: 1 });
    expect(s.numeros()).toEqual([]);
    // la baja no lleva remito
    await darDeBajaStock({ articuloId: a, depositoId: villaguay, cantidad: "1", motivo: "rotura", fecha: f }, u);
    expect(await proximo(villaguay)).toBe(10679);
  });

  it("varios a la vez no repiten número", async () => {
    await Promise.all([0, 1, 2, 3].map(() => movimientosEnLote([a], async (art, tx) => { const r = remitosPorDeposito(); return entregarATercero({ articuloId: art, depositoId: villaguay, cantidad: "1", destinatario: "X", fecha: f, remitoInterno: await r.tomar(tx, villaguay) }, u, tx); })));
    const nros = (await prisma.movimientoStock.findMany({ where: { tipo: "ENTREGA" } })).map((m) => m.remitoInterno).sort();
    expect(nros).toEqual(["2-10679", "2-10680", "2-10681", "2-10682"]);
  });
});

describe("FB-471: remito de terceros en la labor", () => {
  it("se guarda al crear y al corregir la labor", async () => {
    const { crearLabor } = await import("@/lib/agro/labores");
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "FB471 2026/2027", ciclo: "2026/2027" } });
    const c = await prisma.campo.create({ data: { nombre: "Campo labor FB471" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Labranza" }, create: { nombre: "Labranza" }, update: {} });
    const base = { fecha: "2026-12-20", campaniaId: String(camp.id), campoId: String(c.id), tipoLaborId: String(tipo.id), hectareas: "50", insumos: [] };
    const r = await crearLabor({ ...base, remitoTercero: " 0001-00004567 " }, u);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.labor.findUniqueOrThrow({ where: { id: r.id } })).remitoTercero).toBe("0001-00004567");
    const e = await crearLabor({ ...base, remitoTercero: "R-99" }, u, undefined, r.id);
    if (!e.ok) throw new Error(JSON.stringify(e.errores));
    expect((await prisma.labor.findUniqueOrThrow({ where: { id: e.id } })).remitoTercero).toBe("R-99");
    expect((await crearLabor({ ...base }, u)).ok).toBe(true); // sigue siendo opcional
  });
});
