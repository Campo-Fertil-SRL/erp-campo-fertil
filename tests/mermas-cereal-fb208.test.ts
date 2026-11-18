import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { humedadParaTabla, mermaPropuesta, pctMermaHumedad, type ReglasMerma } from "@/lib/planta/calculos";
import { guardarMermasCereal, leerTablaHumedad } from "@/lib/planta/mermas";
import { guardarIngreso } from "@/lib/planta/servicio";
import { limpiar, adminId } from "./helpers";

const reglas: ReglasMerma = { base: 13.5, tabla: [{ humedad: 13.6, pct: 0.69 }, { humedad: 14, pct: 1.15 }, { humedad: 15, pct: 2.3 }], volatil: 0.1, manipuleo: 0.25, zaranda: 0 };

describe("FB-208: mermas por cereal", () => {
  it("humedad por tabla (fila más alta que no supera; hasta la base, nada) + volátil + manipuleo + zaranda", () => {
    expect([pctMermaHumedad(reglas, 13.5), pctMermaHumedad(reglas, 13.6), pctMermaHumedad(reglas, 14.7), pctMermaHumedad(reglas, 19)]).toEqual([0, 0.69, 1.15, 2.3]);
    // FB-214: se busca base + (humedad de ingreso − humedad a la que se secó): 13,5 + (15,2 − 14) = 14,7
    const m = mermaPropuesta(30000, 15.2, 14, new Decimal(2), reglas);
    expect(m.kg).toBe(450); // 30.000 × (1,15 + 0,1 + 0,25) % = 450
    expect(m.detalle).toMatchObject({ humedad: 1.15, porTabla: true, buscada: 14.7, total: 1.5 });
    expect(humedadParaTabla(reglas, 14.7, null)).toBe(14.7); // sin humedad final: la de ingreso
    expect(mermaPropuesta(30000, 13, 13, new Decimal(0), reglas).kg).toBe(105); // no se secó: solo volátil + manipuleo
    // Sin tabla: la humedad por puntos, como antes
    expect(mermaPropuesta(31800, 15.9, 12, new Decimal(4), null).kg).toBe(1272);
  });

  it("ejemplo de colza: base 8,5 + (19,4 − 11,9) = 16,0 → 8,70 % + manipuleo 0,10 % = 8,80 %", () => {
    const colza: ReglasMerma = { base: 8.5, tabla: [{ humedad: 15.9, pct: 8.59 }, { humedad: 16, pct: 8.7 }, { humedad: 16.1, pct: 8.8 }, { humedad: 19.4, pct: 12.39 }], volatil: 0, manipuleo: 0.1, zaranda: 0 };
    const m = mermaPropuesta(30580, 19.4, 11.9, new Decimal(8), colza);
    expect([m.detalle.buscada, m.detalle.humedad, m.kg, 30580 - m.kg]).toEqual([16, 8.7, 2691, 27889]);
  });

  it("lee la tabla pegada de Excel y avisa los errores", () => {
    expect(leerTablaHumedad("Humedad\tMerma\n14,5\t1,27\n14\t0,69\n\n15;1,84").filas).toEqual([{ humedad: 14, pct: 0.69 }, { humedad: 14.5, pct: 1.27 }, { humedad: 15, pct: 1.84 }]);
    expect(leerTablaHumedad("14 x\n14 1\n14 2").errores.length).toBe(2);
  });
});

describe("FB-208: el ingreso usa las mermas del cereal", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("se guardan por cereal y la merma propuesta del ingreso las aplica", async () => {
    const soja = await prisma.productoCarga.upsert({ where: { nombre: "Cereal FB-208" }, update: {}, create: { nombre: "Cereal FB-208" } });
    expect(await guardarMermasCereal(soja.id, { humedadBase: "13,5", volatil: "0,1", manipuleo: "0,25", zaranda: "", tabla: "13,6\t0,69\n14\t1,15\n15\t2,3" }, actor)).toMatchObject({ ok: true, filas: 3 });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Wagner" } });
    const r = await guardarIngreso({ fecha: "2026-11-02", productoId: String(soja.id), productorId: String(cli.id), operacion: "ACOPIO", kgSinMerma: "30000", humedad: "15,2", humedadFinal: "14", tipoCambio: "1000" } as never, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: r.id } })).mermaKg).toBe(450);
  });
});

describe("FB-209: recalcular la merma de los ingresos ya cargados", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("solo cereales con mermas cargadas, no anulados; muestra antes y aplica (kg sin merma no cambian)", async () => {
    const { recalcularMermas } = await import("@/lib/planta/mermas");
    const colza = await prisma.productoCarga.upsert({ where: { nombre: "Cereal FB-209" }, update: {}, create: { nombre: "Cereal FB-209" } });
    const otro = await prisma.productoCarga.upsert({ where: { nombre: "Otro FB-209" }, update: {}, create: { nombre: "Otro FB-209" } });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Wagner" } });
    const ing = (productoId: number, mermaKg: string, anulado = false) => guardarIngreso({ fecha: "2026-11-02", productoId: String(productoId), productorId: String(cli.id), operacion: "ACOPIO", kgSinMerma: "30580", mermaKg, humedad: "19,4", humedadFinal: "11,9", tipoCambio: "1000" } as never, null, actor).then(async (r) => { if (!r.ok) throw new Error(JSON.stringify(r)); if (anulado) await prisma.ingresoPlanta.update({ where: { id: r.id }, data: { anulado: true } }); return r.id; });
    const a = await ing(colza.id, "2446"); await ing(colza.id, "100", true); const b = await ing(otro.id, "2446");
    await guardarMermasCereal(colza.id, { humedadBase: "8,5", manipuleo: "0,10", tabla: "15,9\t8,59\n16\t8,7\n16,1\t8,8" }, actor);
    const previa = await recalcularMermas(actor, false);
    expect(previa).toMatchObject({ cantidad: 1, porCereal: [{ cereal: "Cereal FB-209", cantidad: 1, antes: 2446, despues: 2691 }] });
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: a } })).mermaKg).toBe(2446); // sin aplicar no toca
    await recalcularMermas(actor, true);
    const x = await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: a } });
    expect([x.kgSinMerma, x.mermaKg, x.kgConMerma]).toEqual([30580, 2691, 27889]);
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: b } })).mermaKg).toBe(2446);
    expect((await recalcularMermas(actor, false)).cantidad).toBe(0);
  });
});

describe("FB-212: solo los cereales en Planta", () => {
  beforeEach(async () => { await limpiar(); });
  it("los productos que no son cereal (broza, fertilizante) no se ofrecen en el ingreso", async () => {
    const { opcionesIngreso } = await import("@/lib/planta/consultas");
    await prisma.productoCarga.upsert({ where: { nombre: "Broza FB-212" }, update: { esCereal: false }, create: { nombre: "Broza FB-212" } });
    await prisma.productoCarga.upsert({ where: { nombre: "Colza FB-212" }, update: { esCereal: true }, create: { nombre: "Colza FB-212", esCereal: true } });
    const nombres = (await opcionesIngreso()).cereales.map((c) => c.etiqueta);
    expect(nombres).toContain("Colza FB-212");
    expect(nombres).not.toContain("Broza FB-212");
  });
});

describe("FB-230: ingresos cerrados", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("no se editan ni anulan, no entran en el recálculo de mermas; se pueden reabrir", async () => {
    const { recalcularMermas } = await import("@/lib/planta/mermas");
    const { cerrarIngresos, anularIngreso } = await import("@/lib/planta/servicio");
    const cer = await prisma.productoCarga.upsert({ where: { nombre: "Cereal FB-230" }, update: {}, create: { nombre: "Cereal FB-230" } });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Wagner" } });
    const ent = { fecha: "2026-11-02", productoId: String(cer.id), productorId: String(cli.id), operacion: "ACOPIO", kgSinMerma: "30000", mermaKg: "100", humedad: "19,4", humedadFinal: "11,9", tipoCambio: "1000" };
    const r = await guardarIngreso(ent as never, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    await guardarMermasCereal(cer.id, { manipuleo: "0,10" }, actor);
    expect((await recalcularMermas(actor, false)).cantidad).toBe(1);
    expect(await cerrarIngresos([r.id], true, actor)).toBe(1);
    expect((await recalcularMermas(actor, false)).cantidad).toBe(0);
    expect(await guardarIngreso({ ...ent, mermaKg: "200" } as never, r.id, actor)).toMatchObject({ ok: false, errores: { _: expect.stringContaining("cerrado") } });
    expect(await anularIngreso(r.id, "x", actor)).toMatchObject({ ok: false });
    expect(await cerrarIngresos([r.id], false, actor)).toBe(1);
    expect(await guardarIngreso({ ...ent, mermaKg: "200" } as never, r.id, actor)).toMatchObject({ ok: true });
  });
});
