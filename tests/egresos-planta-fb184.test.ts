// FB-184: egresos de planta: de quién es el cereal, de qué silo(s) sale, stock (ingresos − egresos) y flete.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularEgreso, calcularFlete, datosViajePorCtg, guardarEgreso, stockConEgresos, type EntradaEgreso } from "@/lib/planta/egresos";
import { guardarIngreso } from "@/lib/planta/servicio";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const c = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  c.soja = (await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } })).id;
  c.cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
  c.wag = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
  c.campo = (await prisma.campo.create({ data: { nombre: "La Quinta" } })).id;
  c.s1 = (await prisma.siloPlanta.create({ data: { nombre: "Silo 1" } })).id;
  c.s2 = (await prisma.siloPlanta.create({ data: { nombre: "Silo 2" } })).id;
  const ing = (o: Record<string, string>) => guardarIngreso({ fecha: "2026-11-02", productoId: String(c.soja), kgSinMerma: "30000", mermaKg: "0", precioParitaria: "3", tipoCambio: "1000", ...o } as never, null, actor);
  for (const r of [
    await ing({ productorId: String(c.cf), operacion: "PROPIO", campoId: String(c.campo), siloId: String(c.s1) }),
    await ing({ productorId: String(c.cf), operacion: "PROPIO", campoId: String(c.campo), siloId: String(c.s2) }),
    await ing({ productorId: String(c.wag), operacion: "ACOPIO", siloId: String(c.s1) }),
  ]) if (!r.ok) throw new Error(JSON.stringify(r.errores));
});

const egreso = (o: Partial<EntradaEgreso> = {}): EntradaEgreso => ({ fecha: "2026-11-10", productoId: String(c.soja), titularId: String(c.cf), kgNetos: "35000", silos: { [c.s1]: "20000", [c.s2]: "15000" }, ...o });
const stock = async () => Object.fromEntries((await stockConEgresos()).map((f) => [`${f.duenio}|${f.silo}`, [f.ingresado, f.egresado, f.kg]]));

describe("FB-184: egresos de planta", () => {
  it("sale de uno o varios silos del dueño y descuenta el stock; anulado o directo no descuenta", async () => {
    const r = await guardarEgreso(egreso(), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect(await stock()).toEqual({ "Propio|Silo 1": [30000, 20000, 10000], "Propio|Silo 2": [30000, 15000, 15000], "Wagner|Silo 1": [30000, 0, 30000] });
    // Del tercero en acopio
    const w = await guardarEgreso(egreso({ titularId: String(c.wag), kgNetos: "12000", silos: { [c.s1]: "12000" } }), null, actor);
    expect(w.ok).toBe(true);
    expect((await stock())["Wagner|Silo 1"]).toEqual([30000, 12000, 18000]);
    // Directo: sin silos y sin descontar
    expect((await guardarEgreso(egreso({ directo: "1", silos: {} }), null, actor)).ok).toBe(true);
    expect((await stock())["Propio|Silo 1"]).toEqual([30000, 20000, 10000]);
    // Anular devuelve el stock
    expect(await anularEgreso(r.id, "cargado dos veces", actor)).toEqual({ ok: true });
    expect((await stock())["Propio|Silo 1"]).toEqual([30000, 0, 30000]);
  });

  it("los kg de los silos tienen que sumar los netos; datos inválidos no se guardan", async () => {
    expect(await guardarEgreso(egreso({ silos: { [c.s1]: "20000" } }), null, actor)).toMatchObject({ ok: false, errores: { silos: expect.stringMatching(/suman 20\.000/) } });
    expect(await guardarEgreso(egreso({ silos: {} }), null, actor)).toMatchObject({ ok: false, errores: { silos: expect.any(String) } });
    expect(await guardarEgreso(egreso({ kgNetos: "abc", titularId: "" }), null, actor)).toMatchObject({ ok: false, errores: { kgNetos: expect.any(String), titularId: expect.any(String) } });
    expect(await guardarEgreso(egreso({ silos: { 99999: "35000" } }), null, actor)).toMatchObject({ ok: false, errores: { silos: "Silo inválido" } });
    expect(await prisma.egresoPlanta.count()).toBe(0);
  });

  it("flete: tarifa por tonelada × t descargadas (o netas) + IVA; editar recalcula y reemplaza los silos", async () => {
    // Como la planilla: 30.380 kg descargados × $9.864/t = $299.668,32 + 21 %
    const f = calcularFlete(9864, 30380, 21);
    expect([f.neto?.toString(), f.iva?.toString(), f.total?.toString()]).toEqual(["299668.32", "62930.35", "362598.67"]);
    const r = await guardarEgreso(egreso({ tarifaFlete: "9864", km: "11" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: r.id } })).netoFlete?.toString()).toBe("345240"); // 35 t netas
    const e = await guardarEgreso(egreso({ tarifaFlete: "9864", kgDescargados: "30380", kgAplicados: "28423", factor: "90", silos: { [c.s2]: "35000" } }), r.id, actor);
    expect(e.ok).toBe(true);
    const x = await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: r.id }, include: { silos: true } });
    expect([x.netoFlete?.toString(), x.totalFlete?.toString(), x.factor?.toString(), x.silos.map((s) => [s.siloId, s.kg])]).toEqual(["299668.32", "362598.67", "90", [[c.s2, 35000]]]);
    expect(await prisma.auditoria.count({ where: { modulo: "planta", operacion: "EDITAR" } })).toBe(1);
  });
});

describe("FB-236: el egreso trae los datos del viaje por su CTG / remito", () => {
  it("busca sin importar guiones, espacios ni ceros adelante; propio → titular Campo Fértil", async () => {
    await prisma.productoCarga.update({ where: { id: c.soja }, data: { esCereal: true } });
    const dest = await prisma.lugar.create({ data: { nombre: "Terminal 6", localidad: "Timbúes" } });
    await prisma.viaje.create({ data: { fecha: new Date("2026-11-12"), clienteId: c.wag, origenId: dest.id, destinoId: dest.id, productoId: c.soja, toneladas: "30.12", toneladasDestino: "29.98", cartaPorte: "010-2034-5678", mercaderiaPropia: true, kmReales: 320 } });
    const r = await datosViajePorCtg("10 2034 5678");
    expect(r?.valores).toMatchObject({ fecha: "2026-11-12", productoId: String(c.soja), titularId: String(c.cf), kgNetos: "30120", kgDescargados: "29980", destino: "Terminal 6", localidad: "Timbúes", km: "320", transporte: "Propio" });
    expect(await datosViajePorCtg("999")).toBeNull();
  });
});
