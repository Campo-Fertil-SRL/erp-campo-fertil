import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { entregarATercero, ingresarStock } from "@/lib/agro/stock";
import { borrarStockInsumos, resumenBorrarStockInsumos } from "@/lib/agro/borrarStockInsumos";
import { adminId, limpiar } from "./helpers";

describe("FB-336: borrar el stock de los insumos para volver a importar", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("borra saldos, lotes y movimientos de los insumos no usados; los productos quedan; avisa los usados", async () => {
    const dep = (await prisma.deposito.upsert({ where: { nombre: "Dep FB336" }, update: {}, create: { nombre: "Dep FB336" } })).id;
    const a = await prisma.articulo.create({ data: { nombre: "Glifo FB336", tipo: "INSUMO_AGRO", unidad: "L", codigo: "FB336-A", precioCosto: "4" } });
    const b = await prisma.articulo.create({ data: { nombre: "Semilla FB336", tipo: "INSUMO_AGRO", unidad: "UNIDAD" } });
    const rep = await prisma.articulo.create({ data: { nombre: "Repuesto FB336", tipo: "REPUESTO", unidad: "UNIDAD" } });
    const d = new Date("2026-12-01T00:00:00Z");
    await ingresarStock({ articuloId: a.id, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: d, loteProveedor: "L1" }, actor);
    await ingresarStock({ articuloId: b.id, depositoId: dep, cantidad: "30", costoUnitario: "5", fecha: d }, actor);
    await entregarATercero({ articuloId: b.id, depositoId: dep, cantidad: "1", destinatario: "Juan", fecha: d }, actor); // b ya se usó
    await ingresarStock({ articuloId: rep.id, depositoId: dep, cantidad: "3", costoUnitario: "5", fecha: d }, actor);
    const r = await resumenBorrarStockInsumos();
    expect(r).toMatchObject({ insumos: 1, movimientos: 1, unidades: 100, omitidos: [{ nombre: "Semilla FB336", motivo: "entregado a un tercero" }] });
    expect(await borrarStockInsumos(2, actor)).toMatchObject({ ok: false });
    expect(await borrarStockInsumos(1, actor)).toEqual({ ok: true, insumos: 1, movimientos: 1 });
    expect(await prisma.stockArticulo.count({ where: { articuloId: a.id } })).toBe(0);
    expect(await prisma.stockLote.count({ where: { articuloId: a.id } })).toBe(0);
    expect(await prisma.movimientoStock.count({ where: { articuloId: a.id } })).toBe(0);
    expect((await prisma.articulo.findUniqueOrThrow({ where: { id: a.id } })).codigo).toBe("FB336-A"); // el producto queda
    expect(Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: b.id } })).cantidad)).toBe(29); // el usado no se toca
    expect(await prisma.stockArticulo.count({ where: { articuloId: rep.id } })).toBe(1); // los repuestos no se tocan
    const au = await prisma.auditoria.findFirstOrThrow({ where: { modulo: "stock", operacion: "ELIMINAR" } });
    expect(JSON.stringify(au.antes)).toMatch(/Glifo FB336/);
  });
});
