import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { calcularIngreso } from "@/lib/planta/calculos";
import { anularIngreso, guardarIngreso, preciosPara, stockPlanta } from "@/lib/planta/servicio";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  ctx.soja = (await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: { humedadBase: "13.5" }, create: { nombre: "Soja", humedadBase: "13.5" } })).id;
  ctx.cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
  ctx.wag = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
  ctx.s1 = (await prisma.siloPlanta.create({ data: { nombre: "Silo 1" } })).id;
  await prisma.precioServicioPlanta.createMany({ data: [{ servicio: "PARITARIA", precioUsd: "3.5" }, { servicio: "SECADO", precioUsd: "4.5" }, { servicio: "PARITARIA", clienteId: ctx.cf, precioUsd: "3" }] });
});
const base = (o: Record<string, string> = {}) => ({ fecha: "2026-11-02", productoId: String(ctx.soja), productorId: String(ctx.wag), operacion: "ACOPIO", kgSinMerma: "30000", mermaKg: "420", humedad: "13,4", humedadFinal: "12", precioParitaria: "3", precioSecado: "4,5", tipoCambio: "1000", siloId: String(ctx.s1), ...o });

describe("FB-160: planta — ingresos", () => {
  it("cálculo: kg con merma, puntos, paritaria y secado (fórmulas de la planilla)", () => {
    const c = calcularIngreso({ kgSinMerma: 30000, mermaKg: 420, humedad: 13.4, humedadFinal: 12, precioParitaria: 3, precioSecado: 4.5, precioFumigacion: null, tipoCambio: 1000, alicuotaIva: 21 });
    expect([c.kgConMerma, c.puntos?.toString(), c.usdParitaria.toString(), c.usdSecado.toString(), c.totalUsd.toString(), c.neto.toString(), c.iva.toString(), c.total.toString()])
      .toEqual([29580, "1.4", "90", "189", "279", "279000", "58590", "337590"]);
  });

  it("precios: el del cliente si tiene, si no el general", async () => {
    expect((await preciosPara(ctx.cf)).PARITARIA).toBe("3");
    expect((await preciosPara(ctx.wag)).PARITARIA).toBe("3.5");
    expect((await preciosPara(ctx.wag)).SECADO).toBe("4.5");
  });

  it("guarda el ingreso, suma al stock del tercero (acopio) y el propio; directo y anulado no suman", async () => {
    const r = await guardarIngreso(base(), null, actor);
    expect(r.ok).toBe(true);
    const i = await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: (r as { id: number }).id } });
    expect([i.kgConMerma, i.puntos?.toString(), i.totalServicios.toString(), i.estadoServicios]).toEqual([29580, "1.4", "337590", "PENDIENTE"]);
    await guardarIngreso(base({ productorId: String(ctx.cf), operacion: "PROPIO", kgSinMerma: "10000", mermaKg: "0", precioSecado: "", humedad: "", humedadFinal: "" }), null, actor);
    await guardarIngreso(base({ directo: "1", kgSinMerma: "5000", mermaKg: "0" }), null, actor);
    const r4 = await guardarIngreso(base({ kgSinMerma: "7000", mermaKg: "0" }), null, actor);
    await anularIngreso((r4 as { id: number }).id, "error de carga", actor);
    const st = await stockPlanta();
    expect(st.map((s) => [s.duenio, s.silo, s.kg]).sort()).toEqual([["Propio", "Silo 1", 10000], ["Wagner", "Silo 1", 29580]]);
  });

  it("valida: kilos, humedad final, dólar para los servicios, viaje con un solo ingreso", async () => {
    expect(await guardarIngreso(base({ kgSinMerma: "" }), null, actor)).toMatchObject({ ok: false, errores: { kgSinMerma: expect.any(String) } });
    expect(await guardarIngreso(base({ mermaKg: "40000" }), null, actor)).toMatchObject({ ok: false, errores: { mermaKg: expect.any(String) } });
    expect(await guardarIngreso(base({ humedadFinal: "15" }), null, actor)).toMatchObject({ ok: false, errores: { humedadFinal: expect.any(String) } });
    expect(await guardarIngreso(base({ tipoCambio: "" }), null, actor)).toMatchObject({ ok: false, errores: { tipoCambio: expect.any(String) } });
    const l = (await prisma.lugar.create({ data: { nombre: "Campo" } })).id, p = (await prisma.lugar.create({ data: { nombre: "Planta" } })).id;
    const v = await prisma.viaje.create({ data: { fecha: new Date("2026-11-02T00:00:00Z"), clienteId: ctx.wag, origenId: l, destinoId: p } });
    expect((await guardarIngreso(base({ viajeId: String(v.id) }), null, actor)).ok).toBe(true);
    expect(await guardarIngreso(base({ viajeId: String(v.id) }), null, actor)).toMatchObject({ ok: false, errores: { viajeId: expect.stringMatching(/ya tiene el ingreso/) } });
  });
});
