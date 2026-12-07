import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { categoriaDe, confirmarImportacionInsumos, limpiarNombre, prepararImportacionInsumos, unidadDelNombre } from "@/lib/agro/importarInsumos";
import { adminId, limpiar } from "./helpers";

const limpiarInsumos = async () => {
  const arts = await prisma.articulo.findMany({ where: { codigo: { startsWith: "T308-" } }, select: { id: true } });
  const ids = arts.map((a) => a.id);
  await prisma.movimientoStock.deleteMany({ where: { articuloId: { in: ids } } });
  await prisma.stockArticulo.deleteMany({ where: { articuloId: { in: ids } } });
  await prisma.articulo.deleteMany({ where: { id: { in: ids } } });
  await prisma.deposito.deleteMany({ where: { nombre: { startsWith: "Sucursal 308" } } });
};

describe("FB-308: importación de insumos con stock por depósito y precios", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); await limpiarInsumos(); actor = await adminId(); });

  it("grupos y unidades", () => {
    expect(["COADYUVANTES", "FERTILIZANTES", "HERBICIDAS", "FUNGUICIDAS", "INSECTICIDAS", "INOCULANTES/CURASEMI", "SEMILLAS- SORGO", "VARIOS"].map(categoriaDe))
      .toEqual(["COADYUVANTE", "FERTILIZANTE", "HERBICIDA", "FUNGICIDA", "INSECTICIDA", "INOCULANTE", "SEMILLA", "OTRO"]);
    expect(["ACEITE VEG DASH HC x5lt", "BIFENTRIN 25% \"PHILTRIN\" x 5 lts", "CORAGEN EVO 60% x500cc", "FERTISTART x20kg", "CLORIMURON 75 x100g", "HUSSAR PACK", "SILO BOLSA 6*60"].map(unidadDelNombre))
      .toEqual(["L", "L", "L", "KG", "KG", "UNIDAD", "UNIDAD"]);
    expect(limpiarNombre('"ACEITE VEGETAL ""DEGSER OIL"" x20lt"')).toBe('ACEITE VEGETAL "DEGSER OIL" x20lt');
    expect(limpiarNombre('RIZOSPRAY "INTEGRUM"  x10lt')).toBe('RIZOSPRAY "INTEGRUM" x10lt');
  });

  it("primero solo los nombres (formato de la planilla del proveedor), después con precios y stock por depósito", async () => {
    // Como el Excel que pasaron: Articulo (código), Denominacion y Grupo, con un renglón repetido
    const p1 = await prepararImportacionInsumos([
      ["Articulo", "Denominacion", "Grupo"],
      ["T308-C1", "ABSOLUT ME x5lt", "COADYUVANTES"],
      ["T308-C1", "ABSOLUT ME x5lt", "COADYUVANTES"],
      ["T308-H1", "CLORIMURON 75 x100g", "HERBICIDAS"],
      ["T308-X1", "PRODUCTO RARO", "ZAPATOS"],
    ]);
    expect(p1.filas.slice(0, 3).map((f) => [f.codigo, f.categoria, f.unidad, f.errores.length])).toEqual([["T308-C1", "COADYUVANTE", "UNIDAD", 0], ["T308-C1", "COADYUVANTE", "UNIDAD", 1], ["T308-H1", "HERBICIDA", "UNIDAD", 0]]);
    expect(p1.filas[0].avisos).toContain("Unidad: envase (cada uno trae litros, según el nombre)");
    expect(p1.filas[1].errores[0]).toMatch(/Repetida/);
    expect(p1.filas[3].errores[0]).toMatch(/ZAPATOS/);
    const ok1 = p1.filas.filter((f) => !f.errores.length);
    const r1 = await confirmarImportacionInsumos(ok1, actor);
    expect(r1).toEqual({ ok: true, r: { creados: 2, actualizados: 0, depositos: 0, movimientos: 0 } });

    // Ahora completa: precios en USD y cantidades por sucursal (una sucursal nueva)
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), valor: "1000", fuente: "MANUAL" } as never });
    const p2 = await prepararImportacionInsumos([
      ["Código", "Producto", "Grupo", "Unidad", "Precio de costo", "Precio de venta", "Moneda", "Sucursal 308 Norte", "Sucursal 308 Sur"],
      ["T308-C1", "ABSOLUT ME x5lt", "", "", "10,5", "14", "USD", "20", "5"],
      ["T308-H1", "CLORIMURON 75 x100g", "", "kg", "8000", "11000", "Pesos", "3", ""],
    ]);
    expect(p2.depositos).toEqual([{ nombre: "Sucursal 308 Norte", nuevo: true }, { nombre: "Sucursal 308 Sur", nuevo: true }]);
    expect(p2.filas.every((f) => !f.errores.length && f.existente)).toBe(true);
    const r2 = await confirmarImportacionInsumos(p2.filas, actor);
    expect(r2).toEqual({ ok: true, r: { creados: 0, actualizados: 2, depositos: 2, movimientos: 3 } });
    const c1 = await prisma.articulo.findUniqueOrThrow({ where: { codigo: "T308-C1" }, include: { stock: { include: { deposito: true } } } });
    expect([Number(c1.precioCosto), Number(c1.precioVenta), c1.monedaPrecio]).toEqual([10.5, 14, "USD"]);
    expect(c1.stock.map((s) => [s.deposito.nombre, Number(s.cantidad), Number(s.costoPromedio)]).sort()).toEqual([["Sucursal 308 Norte", 20, 10500], ["Sucursal 308 Sur", 5, 10500]]);

    // Volver a subir con menos cantidad: sale como ajuste; la celda vacía no toca
    const p3 = await prepararImportacionInsumos([["Código", "Producto", "Sucursal 308 Norte", "Sucursal 308 Sur"], ["T308-C1", "ABSOLUT ME x5lt", "12", ""]]);
    expect(await confirmarImportacionInsumos(p3.filas, actor)).toMatchObject({ ok: true, r: { movimientos: 1 } });
    const s = await prisma.stockArticulo.findMany({ where: { articuloId: c1.id }, include: { deposito: true } });
    expect(s.map((x) => [x.deposito.nombre, Number(x.cantidad)]).sort()).toEqual([["Sucursal 308 Norte", 12], ["Sucursal 308 Sur", 5]]);
    expect(await prisma.movimientoStock.count({ where: { articuloId: c1.id, tipo: "AJUSTE" } })).toBe(1);
    await prisma.cotizacion.deleteMany({ where: { tipo: "DOLAR", valor: "1000" } });
  });

  it("FB-311: inventario con un renglón por producto y depósito (precios en USD; 0 = sin precio)", async () => {
    const p = await prepararImportacionInsumos([
      ["Articulo", "Denominacion", "Ex.Fisica", "Deposito", "Grupo", "Costo (USD)", "Stock Valorizado (USD)", "VENTA USD "],
      ["T308-B1", "BIOFUSIÓN LECITINA DE SOJA 30% x 5lt", "427", "Sucursal 308 Norte", "COADYUVANTES", "48.23", "20594.21", "57.875999999999998"],
      ["T308-A1", "ABSOLUT ME", "9", "Sucursal 308 Norte", "COADYUVANTES", "0", "0", "0"],
      ["T308-B1", "BIOFUSIÓN LECITINA DE SOJA 30% x 5lt", "32", "Sucursal 308 Sur", "COADYUVANTES", "48.23", "1543.36", ""],
      ["T308-S1", "SEM. SOJA NEO 64S25 x40kg", "1678", "Sucursal 308 Norte", "SEMILLAS- SOJA", "", "", ""],
    ]);
    expect(p.resumen[0]).toBe("4 renglón(es) → 3 producto(s)");
    expect(p.columnas.find((c) => c.titulo.startsWith("Stock Valorizado"))?.uso).toMatch(/no se usa/);
    const b = p.filas.find((f) => f.codigo === "T308-B1")!;
    expect([b.n, b.categoria, b.unidad, b.precioCosto, b.precioVenta, b.moneda, b.cantidades]).toEqual([2, "COADYUVANTE", "UNIDAD", "48.23", "57.876", "USD", [{ deposito: "Sucursal 308 Norte", cantidad: "427" }, { deposito: "Sucursal 308 Sur", cantidad: "32" }]]);
    expect(b.avisos[0]).toBe("Junta 2 renglones (uno por depósito)");
    const a = p.filas.find((f) => f.codigo === "T308-A1")!;
    expect([a.precioCosto, a.precioVenta]).toEqual([null, null]);
    expect(p.filas.find((f) => f.codigo === "T308-S1")!.categoria).toBe("SEMILLA");
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), valor: "1000", fuente: "MANUAL" } as never });
    expect(await confirmarImportacionInsumos(p.filas, actor)).toEqual({ ok: true, r: { creados: 3, actualizados: 0, depositos: 2, movimientos: 4 } });
    const s = await prisma.stockArticulo.findMany({ where: { articulo: { codigo: "T308-B1" } }, include: { deposito: true } });
    expect(s.map((x) => [x.deposito.nombre, Number(x.cantidad), Number(x.costoPromedio)]).sort()).toEqual([["Sucursal 308 Norte", 427, 48230], ["Sucursal 308 Sur", 32, 48230]]);
    await prisma.cotizacion.deleteMany({ where: { tipo: "DOLAR", valor: "1000" } });
  });

  it("FB-325: inventario con lotes: varios renglones del mismo producto y depósito son sus lotes", async () => {
    const enc = ["Articulo", "Denominacion", "Ex.Fisica", "Lote", "Deposito", "Grupo", "Costo (USD)", "VENTA USD"];
    const p = await prepararImportacionInsumos([
      enc,
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "131", "2AG171224", "Sucursal 325", "COADYUVANTES", "48.23", "57.876"],
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "204", "2AG261124", "Sucursal 325", "COADYUVANTES", "49.23", "59.076"],
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "92", "3AG270423", "Sucursal 325", "COADYUVANTES", "50.23", "60.276"],
      ["T325-A", "ABSOLUT T325", "4", "AAA6JDM051", "Sucursal 325", "COADYUVANTES", "0", "72.5"],
      ["T325-A", "ABSOLUT T325", "0", "", "Sucursal 325", "COADYUVANTES", "0", "0"],
    ]);
    const b = p.filas.find((f) => f.codigo === "T325-B")!;
    expect(b.cantidades.map((c) => [c.cantidad, c.lotes?.map((l) => [l.lote, l.cantidad, l.costo])])).toEqual([["427", [["2AG171224", "131", "48.23"], ["2AG261124", "204", "49.23"], ["3AG270423", "92", "50.23"]]]]);
    expect(Number(b.precioCosto)).toBeCloseTo((131 * 48.23 + 204 * 49.23 + 92 * 50.23) / 427, 3);
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), valor: "1000", fuente: "MANUAL" } as never });
    expect(await confirmarImportacionInsumos(p.filas, actor)).toMatchObject({ ok: true, r: { creados: 2, movimientos: 4 } });
    const lotes = async (codigo: string) => (await prisma.stockLote.findMany({ where: { articulo: { codigo }, cantidad: { gt: 0 } }, orderBy: { lote: "asc" } })).map((l) => [l.lote, Number(l.cantidad)]);
    expect(await lotes("T325-B")).toEqual([["2AG171224", 131], ["2AG261124", 204], ["3AG270423", 92]]);
    expect(Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articulo: { codigo: "T325-B" } } })).cantidad)).toBe(427);
    // Segundo inventario: un lote baja, otro desaparece (queda en 0) y aparece uno nuevo
    const p2 = await prepararImportacionInsumos([
      enc,
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "100", "2AG171224", "Sucursal 325", "COADYUVANTES", "48.23", "57.876"],
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "92", "3AG270423", "Sucursal 325", "COADYUVANTES", "50.23", "60.276"],
      ["T325-B", "BIOFUSIÓN T325 x 5lt", "50", "4XY010126", "Sucursal 325", "COADYUVANTES", "52", "62"],
    ]);
    expect(await confirmarImportacionInsumos(p2.filas, actor)).toMatchObject({ ok: true });
    expect(await lotes("T325-B")).toEqual([["2AG171224", 100], ["3AG270423", 92], ["4XY010126", 50]]);
    expect(Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articulo: { codigo: "T325-B" } } })).cantidad)).toBe(242);
    // Volver a subir lo mismo no mueve nada
    expect(await confirmarImportacionInsumos(p2.filas, actor)).toMatchObject({ ok: true, r: { movimientos: 0 } });
    // Los lotes tienen que sumar lo del depósito
    const mal = JSON.parse(JSON.stringify(p2.filas));
    mal[0].cantidades[0].lotes[0].cantidad = "1";
    expect(await confirmarImportacionInsumos(mal, actor)).toMatchObject({ ok: false, errores: [expect.stringMatching(/no suman/)] });
    await prisma.cotizacion.deleteMany({ where: { tipo: "DOLAR", valor: "1000" } });
  });
});
