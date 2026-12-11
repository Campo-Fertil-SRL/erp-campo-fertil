// FB-366: una labor repartida en varios campos / lotes se modifica y se anula de una sola vez.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularLabor, crearLaborRepartida, editarLaborRepartida } from "@/lib/agro/labores";
import { ingresarStock } from "@/lib/agro/stock";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });

describe("FB-366: labor repartida como una sola", () => {
  it("se modifica entera: cambian cantidades y lotes, el stock alcanza, se quitan y agregan partes; se anula entera", async () => {
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } }), b = await prisma.campo.create({ data: { nombre: "B" } }), c = await prisma.campo.create({ data: { nombre: "C" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const dep = (await prisma.deposito.upsert({ where: { nombre: "Dep FB366" }, update: {}, create: { nombre: "Dep FB366" } })).id;
    const art = await prisma.articulo.create({ data: { nombre: "Glifo FB366", tipo: "INSUMO_AGRO", unidad: "L" } });
    await ingresarStock({ articuloId: art.id, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: new Date("2026-10-01T00:00:00Z") }, u);
    const saldo = async () => Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: art.id } })).cantidad);
    const base = { fecha: "2026-10-02", campaniaId: String(camp.id), tipoLaborId: String(tipo.id), hectareas: "", costoServicio: "900",
      insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "90" }], insumosManuales: [{ descripcion: "Aceite", categoria: "OTRO", cantidad: "1", valor: "300", modo: "ARS_U" }] };
    const r = await crearLaborRepartida(base as never, [{ campoId: String(a.id), hectareas: "60" }, { campoId: String(b.id), hectareas: "30" }], u);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect(await saldo()).toBe(10);
    const grupo = (await prisma.labor.findUniqueOrThrow({ where: { id: r.ids[0] } })).grupo!;
    // Se corrige: 100 l en vez de 90 (con 10 de stock libre alcanza porque primero vuelve todo), y pasa a 3 campos
    const e = await editarLaborRepartida(grupo, { ...base, insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "100" }] } as never,
      [{ campoId: String(a.id), hectareas: "50" }, { campoId: String(b.id), hectareas: "25" }, { campoId: String(c.id), hectareas: "25" }], u);
    if (!e.ok) throw new Error(JSON.stringify(e.errores));
    expect(e.ids.slice(0, 2)).toEqual(r.ids); // las partes que siguen se corrigen en el lugar
    expect(await saldo()).toBe(0);
    let labs = await prisma.labor.findMany({ where: { grupo, anulada: false }, orderBy: { id: "asc" }, include: { consumos: true, insumosManuales: true } });
    expect(labs.map((l) => [l.campoId, Number(l.hectareas), Number(l.costoServicio), -l.consumos.reduce((t, m) => t + Number(m.cantidad), 0), Number(l.insumosManuales[0].importe)]))
      .toEqual([[a.id, 50, 450, 50, 150], [b.id, 25, 225, 25, 75], [c.id, 25, 225, 25, 75]]);
    // Se quita un campo: esa parte queda anulada
    const e2 = await editarLaborRepartida(grupo, base as never, [{ campoId: String(a.id), hectareas: "45" }, { campoId: String(c.id), hectareas: "45" }], u);
    if (!e2.ok) throw new Error(JSON.stringify(e2.errores));
    expect(await saldo()).toBe(10);
    const labs2 = await prisma.labor.findMany({ where: { grupo }, orderBy: { id: "asc" } });
    expect(labs2.map((l) => [l.campoId, l.anulada])).toEqual([[a.id, false], [c.id, false], [c.id, true]]);
    // Si algo falla, no cambia nada
    expect((await editarLaborRepartida(grupo, { ...base, insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "500" }] } as never, [{ campoId: String(a.id), hectareas: "45" }, { campoId: String(c.id), hectareas: "45" }], u)).ok).toBe(false);
    expect(await saldo()).toBe(10);
    // Anular una parte anula la labor entera y devuelve todo
    await anularLabor(labs2[1].id, u, "error");
    expect(await prisma.labor.count({ where: { grupo, anulada: false } })).toBe(0);
    expect(await saldo()).toBe(100);
  });
});

describe("FB-367: servicio de tercero sin valor por ha", () => {
  it("se puede guardar sin el valor (queda pendiente en 0) y cargarlo después", async () => {
    const { crearLabor } = await import("@/lib/agro/labores");
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const con = await prisma.proveedor.create({ data: { razonSocial: "Contratista FB367" } });
    const base = { fecha: "2026-10-02", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", servicio: "TERCERO", contratistaId: String(con.id), insumos: [] };
    const r = await crearLabor(base, u);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect(Number((await prisma.labor.findUniqueOrThrow({ where: { id: r.id } })).costoServicio)).toBe(0);
    const e = await crearLabor({ ...base, precioHa: "1000", monedaPrecio: "ARS", cotizacion: "1000" }, u, undefined, r.id);
    if (!e.ok) throw new Error(JSON.stringify(e.errores));
    expect(Number((await prisma.labor.findUniqueOrThrow({ where: { id: r.id } })).costoServicio)).toBe(100000);
    // Sin contratista sigue siendo obligatorio
    expect(await crearLabor({ ...base, contratistaId: "" }, u)).toMatchObject({ ok: false, errores: { contratistaId: expect.any(String) } });
  });
});
