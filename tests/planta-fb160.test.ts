import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { calcularIngreso } from "@/lib/planta/calculos";
import { opcionesIngreso } from "@/lib/planta/consultas";
import { marcarIngresoPlanta } from "@/lib/viajes/servicio";
import { anularIngreso, cambiarPreciosServicios, guardarIngreso, preciosPara, stockPlanta } from "@/lib/planta/servicio";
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
const base = (o: Record<string, string> = {}) => ({ fecha: "2026-11-02", productoId: String(ctx.soja), productorId: String(ctx.wag), operacion: "ACOPIO", kgSinMerma: "30000", mermaKg: "420", humedad: "13,4", humedadFinal: "12,4", precioParitaria: "3", precioSecado: "4,5", tipoCambio: "1000", siloId: String(ctx.s1), ...o });

describe("FB-160: planta — ingresos", () => {
  it("cálculo: kg con merma, puntos, paritaria y secado (fórmulas de la planilla)", () => {
    const c = calcularIngreso({ kgSinMerma: 30000, mermaKg: 420, humedad: 13.4, humedadFinal: 12.4, precioParitaria: 3, precioSecado: 4.5, precioFumigacion: null, tipoCambio: 1000, alicuotaIva: 21 });
    expect([c.kgConMerma, c.puntos?.toString(), c.usdParitaria.toString(), c.usdSecado.toString(), c.totalUsd.toString(), c.neto.toString(), c.iva.toString(), c.total.toString()])
      .toEqual([29580, "1", "90", "135", "225", "225000", "47250", "272250"]);
    // FB-213: los puntos se redondean siempre hacia arriba (1,1 → 2; 1,5 → 2; 3,6 → 4; 3,4 → 4; 3,0 → 3)
    const p = (h: number) => calcularIngreso({ kgSinMerma: 1000, mermaKg: 0, humedad: h, humedadFinal: 12, precioParitaria: null, precioSecado: 1, precioFumigacion: null, tipoCambio: 1, alicuotaIva: 0 }).puntos?.toString();
    expect([p(13.1), p(13.5), p(15.6), p(15.4), p(15), p(11)]).toEqual(["2", "2", "4", "4", "3", "0"]);
  });

  it("precios: el general; Campo Fértil tiene el suyo (FB-173)", async () => {
    expect((await preciosPara(ctx.cf)).PARITARIA).toBe("3");
    expect((await preciosPara(ctx.wag)).PARITARIA).toBe("3.5");
    expect((await preciosPara(ctx.wag)).SECADO).toBe("4.5");
  });

  it("guarda el ingreso, suma al stock del tercero (acopio) y el propio; directo y anulado no suman", async () => {
    const r = await guardarIngreso(base(), null, actor);
    expect(r.ok).toBe(true);
    const i = await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: (r as { id: number }).id } });
    expect([i.kgConMerma, i.puntos?.toString(), i.totalServicios.toString(), i.estadoServicios]).toEqual([29580, "1", "272250", "PENDIENTE"]);
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza" } });
    // FB-164: Campo Fértil sin campo, o un tercero como propio, no se aceptan
    expect(await guardarIngreso(base({ productorId: String(ctx.cf), operacion: "PROPIO" }), null, actor)).toMatchObject({ ok: false, errores: { campoId: "Elegí el campo" } });
    expect(await guardarIngreso(base({ productorId: String(ctx.cf), operacion: "ACOPIO", campoId: String(campo.id) }), null, actor)).toMatchObject({ ok: false, errores: { operacion: expect.any(String) } });
    expect(await guardarIngreso(base({ operacion: "PROPIO" }), null, actor)).toMatchObject({ ok: false, errores: { operacion: expect.any(String) } });
    const rcf = await guardarIngreso(base({ productorId: String(ctx.cf), operacion: "PROPIO", campoId: String(campo.id), kgSinMerma: "10000", mermaKg: "0", precioSecado: "", humedad: "", humedadFinal: "" }), null, actor);
    // FB-165: lo de Campo Fértil no se factura (gasto del campo); un tercero queda pendiente de facturar
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: (rcf as { id: number }).id } })).estadoServicios).toBe("INTERNO");
    expect(i.estadoServicios).toBe("PENDIENTE");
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
    const v = await prisma.viaje.create({ data: { fecha: new Date("2026-11-02T00:00:00Z"), clienteId: ctx.wag, origenId: l, destinoId: p, productoId: ctx.soja, vaAPlanta: true } });
    // FB-167: solo viajes marcados «Ingreso en planta»
    const sinMarca = await prisma.viaje.create({ data: { fecha: new Date("2026-11-02T00:00:00Z"), clienteId: ctx.wag, origenId: l, destinoId: p, productoId: ctx.soja } });
    expect(await guardarIngreso(base({ viajeId: String(sinMarca.id) }), null, actor)).toMatchObject({ ok: false, errores: { viajeId: expect.stringMatching(/Ingreso en planta/) } });
    const op = await opcionesIngreso();
    expect([op.viajes.some((x) => x.valor === String(v.id)), op.viajes.some((x) => x.valor === String(sinMarca.id))]).toEqual([true, false]);
    // Se marca desde la ficha aunque esté finalizado; no se puede quitar si ya tiene su ingreso
    expect(await marcarIngresoPlanta(sinMarca.id, true, actor)).toBeNull();
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: sinMarca.id } })).vaAPlanta).toBe(true);
    // FB-164: el viaje tiene que ser del mismo cereal
    const maiz = (await prisma.productoCarga.upsert({ where: { nombre: "Maíz" }, update: {}, create: { nombre: "Maíz" } })).id;
    const vm = await prisma.viaje.create({ data: { fecha: new Date("2026-11-02T00:00:00Z"), clienteId: ctx.wag, origenId: l, destinoId: p, productoId: maiz, vaAPlanta: true } });
    expect(await guardarIngreso(base({ viajeId: String(vm.id) }), null, actor)).toMatchObject({ ok: false, errores: { viajeId: "El viaje es de otro cereal" } });
    expect((await guardarIngreso(base({ viajeId: String(v.id) }), null, actor)).ok).toBe(true);
    expect(await guardarIngreso(base({ viajeId: String(v.id) }), null, actor)).toMatchObject({ ok: false, errores: { viajeId: expect.stringMatching(/ya tiene el ingreso/) } });
    expect(await marcarIngresoPlanta(v.id, false, actor)).toMatch(/ya tiene su ingreso/);
  });

  it("FB-168: sin dólar cargado toma el divisa venta BNA del último día anterior al ingreso (FB-177)", async () => {
    await prisma.cotizacion.createMany({ data: [{ tipo: "DOLAR_DIVISA", fecha: new Date("2026-10-30T00:00:00Z"), valor: "1040", fuente: "BNA" }, { tipo: "DOLAR_DIVISA", fecha: new Date("2026-11-02T00:00:00Z"), valor: "1070", fuente: "BNA" }, { tipo: "DOLAR_DIVISA", fecha: new Date("2026-11-05T00:00:00Z"), valor: "1100", fuente: "BNA" }] });
    const r = await guardarIngreso(base({ tipoCambio: "" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: r.id } })).tipoCambio?.toString()).toBe("1040");
    const op = await opcionesIngreso();
    expect(op.dolares.map((d) => d.valor)).toEqual(["1040", "1070", "1100"]);
  });

  it("FB-189: sin merma cargada se propone la de humedad (kg × puntos / 100); la escrita a mano manda", async () => {
    const { mermaPorHumedad, puntosHumedad } = await import("@/lib/planta/calculos");
    expect(mermaPorHumedad(31800, puntosHumedad(15.9, 12))).toBe(1272); // 4 puntos → 30.528 kg con merma
    const r = await guardarIngreso(base({ kgSinMerma: "31800", mermaKg: "", humedad: "15,9", humedadFinal: "12" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const i = await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: r.id } });
    expect([i.mermaKg, i.kgConMerma, i.puntos?.toString()]).toEqual([1272, 30528, "4"]);
    const m = await guardarIngreso(base({ kgSinMerma: "31800", mermaKg: "0", humedad: "15,9", humedadFinal: "12" }), null, actor);
    if (!m.ok) throw new Error(JSON.stringify(m.errores));
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: m.id } })).mermaKg).toBe(0);
  });

  it("FB-193: completa la merma por humedad de los ingresos ya cargados con merma en 0 (no toca las escritas)", async () => {
    const { completarMermas } = await import("@/lib/planta/servicio");
    const a = await guardarIngreso(base({ kgSinMerma: "31800", mermaKg: "0", humedad: "15,9", humedadFinal: "12" }), null, actor);
    const b = await guardarIngreso(base({ kgSinMerma: "30000", mermaKg: "500", humedad: "15,9", humedadFinal: "12" }), null, actor);
    const c = await guardarIngreso(base({ kgSinMerma: "30000", mermaKg: "0", humedad: "12", humedadFinal: "12" }), null, actor);
    if (!a.ok || !b.ok || !c.ok) throw new Error("no guardó");
    expect(await completarMermas(actor, false)).toEqual({ cantidad: 1, kg: 1272 });
    expect(await completarMermas(actor, true)).toEqual({ cantidad: 1, kg: 1272 });
    const kg = async (id: number) => { const i = await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id } }); return [i.mermaKg, i.kgConMerma]; };
    expect([await kg(a.id), await kg(b.id), await kg(c.id)]).toEqual([[1272, 30528], [500, 29500], [0, 30000]]);
    expect(await completarMermas(actor, false)).toEqual({ cantidad: 0, kg: 0 });
  });

  it("FB-163: inhibidor de olor (kg sin merma × precio / 1000) y precio del cliente al facturar", async () => {
    const c = calcularIngreso({ kgSinMerma: 30000, mermaKg: 0, humedad: null, humedadFinal: null, precioParitaria: 3, precioSecado: null, precioFumigacion: null, precioInhibidor: 1.2, tipoCambio: 1000, alicuotaIva: 21 });
    expect([c.usdInhibidor.toString(), c.totalUsd.toString(), c.total.toString()]).toEqual(["36", "126", "152460"]);
    const a = await guardarIngreso(base({ precioInhibidor: "1,2" }), null, actor);
    const b = await guardarIngreso(base({ kgSinMerma: "10000", mermaKg: "0" }), null, actor);
    if (!a.ok || !b.ok) throw new Error("no guardó");
    expect((await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: a.id } })).usdInhibidor.toString()).toBe("36");
    // Al facturar a este cliente: paritaria a U$D 2,5 y dólar 1100; lo demás queda como estaba en cada ingreso
    expect(await cambiarPreciosServicios([a.id, b.id], { precioParitaria: "2,5", tipoCambio: "1100" }, actor)).toEqual({ ok: true, cambiados: 2 });
    const [ia, ib] = await Promise.all([a.id, b.id].map((id) => prisma.ingresoPlanta.findUniqueOrThrow({ where: { id } })));
    // a: 30 t × 2,5 = 75 + secado 30 × 4,5 × 1 punto (1,4 redondeado) = 135 + inhibidor 36 = 246 U$D × 1100 = 270.600 + IVA
    expect([ia.usdParitaria.toString(), ia.usdSecado.toString(), ia.usdInhibidor.toString(), ia.totalUsd.toString(), ia.netoServicios.toString(), ia.totalServicios.toString()]).toEqual(["75", "135", "36", "246", "270600", "327426"]);
    expect([ib.usdParitaria.toString(), ib.usdInhibidor.toString(), ib.tipoCambio?.toString()]).toEqual(["25", "0", "1100"]);
    expect((await cambiarPreciosServicios([a.id], { precioSecado: "x" }, actor)).ok).toBe(false);
    expect(await prisma.auditoria.count({ where: { modulo: "planta", operacion: "EDITAR" } })).toBe(2);
  });
});
