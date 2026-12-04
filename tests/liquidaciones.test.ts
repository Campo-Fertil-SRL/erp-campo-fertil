import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resolverReglaComision, comisionViaje } from "@/lib/viajes/calculos";
import { guardarViaje, cambiarEstadoViaje, agregarGasto, type EntradaViaje } from "@/lib/viajes/servicio";
import { crearLiquidacion, agregarItemManual, quitarItem, cambiarEstadoLiquidacion, crearAdelanto, anularAdelanto, actualizarPendientes } from "@/lib/liquidaciones";
import { pdfLiquidacion } from "@/lib/pdf-liquidacion";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("reglas de comisión (cálculo)", () => {
  const base = { choferId: null, clienteId: null, productoId: null, zonaId: null, kmDesde: null, kmHasta: null, vigenciaHasta: null, activo: true, vigenciaDesde: d("2026-01-01") };
  const reglas = [
    { ...base, id: 1, base: "FACTURACION", valor: "8" },
    { ...base, id: 2, base: "FACTURACION", valor: "10", kmDesde: 400 },
    { ...base, id: 3, base: "TONELADA", valor: "2500", choferId: 7 },
    { ...base, id: 4, base: "VIAJE", valor: "90000", choferId: 7, clienteId: 5 },
  ];
  const c = (o = {}) => ({ choferId: 1, clienteId: 1, productoId: null, zonaId: null, km: 200, fecha: d("2026-09-01"), ...o });
  it("elige la más específica: general, por distancia, por chofer, por chofer+cliente", () => {
    expect(resolverReglaComision(reglas, c())?.id).toBe(1);
    expect(resolverReglaComision(reglas, c({ km: 600 }))?.id).toBe(2);
    expect(resolverReglaComision(reglas, c({ choferId: 7 }))?.id).toBe(3);
    expect(resolverReglaComision(reglas, c({ choferId: 7, clienteId: 5 }))?.id).toBe(4);
  });
  it("calcula por facturación, tonelada, km y viaje", () => {
    const v = { importe: "1000000", toneladas: "30", kmCargados: null, kmReales: 350, kmEstimados: 300 };
    expect(comisionViaje("FACTURACION", "8", v).toString()).toBe("80000");
    expect(comisionViaje("TONELADA", "2500", v).toString()).toBe("75000");
    expect(comisionViaje("KM", "200", v).toString()).toBe("70000");
    expect(comisionViaje("VIAJE", "90000", v).toString()).toBe("90000");
  });
});

describe("liquidaciones", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  const viaje = (o: Partial<EntradaViaje> = {}): EntradaViaje => ({
    fecha: "2026-09-10", clienteId: String(ctx.cli), origenId: String(ctx.o), destinoId: String(ctx.dd), toneladas: "30", unidadId: String(ctx.uni), choferId: String(ctx.ch),
    tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "1000000", tarifaChoferModalidad: "POR_VIAJE", tarifaChoferValor: "1000000", ...o,
  });
  const viajeFinalizado = async (o: Partial<EntradaViaje> = {}) => {
    const r = await guardarViaje(viaje(o), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor);
    return r.id;
  };

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const zona = await prisma.zona.findUniqueOrThrow({ where: { nombre: "Regional" } });
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    Object.assign(ctx, {
      cli: (await prisma.cliente.create({ data: { razonSocial: "Acopio" } })).id,
      o: (await prisma.lugar.create({ data: { nombre: "A", zonaId: zona.id } })).id,
      dd: (await prisma.lugar.create({ data: { nombre: "B", zonaId: zona.id } })).id,
      cam: (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } })).id,
      ch: (await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "8" } })).id,
    });
    ctx.uni = (await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: ctx.cam } })).id;
  });

  it("el viaje guarda la tarifa del chofer (monto); el % de la ficha se aplica recién en la liquidación (FB-033)", async () => {
    const v = await viajeFinalizado({ tarifaChoferValor: "900000" });
    const vj = await prisma.viaje.findUniqueOrThrow({ where: { id: v } });
    expect([vj.tarifaChoferModalidad, vj.importeChofer.toString(), vj.comisionBase, vj.comisionImporte.toString()]).toEqual(["POR_VIAJE", "900000", "PORCENTAJE_TARIFA", "72000"]); // estimada con el 8 %
    await prisma.chofer.update({ where: { id: ctx.ch }, data: { porcentajeComision: "10" } });
    const id = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id } });
    expect([l.facturacion.toString(), l.comision.toString()]).toEqual(["900000", "90000"]); // 10 % al liquidar
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v } })).comisionImporte.toString()).toBe("90000");
    // Una vez liquidada, cambiar la ficha no la toca (salvo Actualizar montos en Borrador)
    await prisma.chofer.update({ where: { id: ctx.ch }, data: { porcentajeComision: "50" } });
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id } })).comision.toString()).toBe("90000");
    // Sin % en la ficha: comisión 0
    await prisma.chofer.update({ where: { id: ctx.ch }, data: { porcentajeComision: null } });
    await viajeFinalizado({ fecha: "2026-11-02" });
    const id2 = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-11-01"), hasta: d("2026-11-30") }, actor);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: id2 } })).comision.toString()).toBe("0");
  });

  it("total = comisión + viáticos + adicionales − descuentos; los adelantos van a la cuenta corriente (FB-030)", async () => {
    const v1 = await viajeFinalizado();
    await agregarGasto(v1, { tipo: "VIATICO", descripcion: "comidas", importe: "15000", fecha: "2026-09-10" }, actor);
    await agregarGasto(v1, { tipo: "PEAJE", descripcion: "", importe: "9999", fecha: "2026-09-10" }, actor); // el peaje no se liquida al chofer
    await viajeFinalizado({ fecha: "2026-09-12", toneladas: "28" });
    await viajeFinalizado({ fecha: "2026-10-05" }); // fuera del período
    await crearAdelanto({ choferId: ctx.ch, fecha: d("2026-09-15"), importe: "50000", concepto: "Anticipo" }, actor);
    const id = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    await agregarItemManual(id, { tipo: "ADICIONAL", descripcion: "Premio", importe: "20000" }, actor);
    await agregarItemManual(id, { tipo: "DESCUENTO", descripcion: "Multa", importe: "5000" }, actor);
    const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id } });
    expect([l.cantidadViajes, l.toneladas.toString(), l.facturacion.toString(), l.comision.toString(), l.viaticos.toString(), l.adelantos.toString(), l.total.toString()])
      .toEqual([2, "58", "2000000", "160000", "15000", "0", "190000"]);
    // No se puede liquidar dos veces
    await expect(crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor)).rejects.toThrow(/No hay viajes/);
    // El adelanto no entra en la liquidación: queda en la cuenta corriente y se puede anular
    const adel = await prisma.adelantoChofer.findFirstOrThrow();
    expect(adel.liquidacionId).toBeNull();
    await expect(anularAdelanto(adel.id, actor)).rejects.toThrow(/motivo/);
    await anularAdelanto(adel.id, actor, "Cargado dos veces");
    await expect(anularAdelanto(adel.id, actor, "otra vez")).rejects.toThrow(/ya está anulado/);
    expect((await prisma.adelantoChofer.findUniqueOrThrow({ where: { id: adel.id } })).motivoAnulacion).toBe("Cargado dos veces");
  });

  it("quitar un viaje en borrador lo libera; estados; anular libera todo; aprobada no se modifica", async () => {
    const v1 = await viajeFinalizado();
    await viajeFinalizado({ fecha: "2026-09-12" });
    const id = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    const item = await prisma.liquidacionItem.findFirstOrThrow({ where: { liquidacionId: id, viajeId: v1 } });
    await quitarItem(id, item.id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v1 } })).liquidacionId).toBeNull();
    expect(await actualizarPendientes(id, actor)).toBe(1);
    await expect(cambiarEstadoLiquidacion(id, "PAGADA", actor, { fechaPago: d("2026-10-01") })).rejects.toThrow(/No se puede/);
    await cambiarEstadoLiquidacion(id, "REVISADA", actor);
    await cambiarEstadoLiquidacion(id, "APROBADA", actor);
    await expect(agregarItemManual(id, { tipo: "ADICIONAL", descripcion: "x", importe: "1" }, actor)).rejects.toThrow(/Borrador/);
    await expect(cambiarEstadoLiquidacion(id, "ANULADA", actor)).rejects.toThrow(/motivo/);
    await cambiarEstadoLiquidacion(id, "ANULADA", actor, { observacion: "error de período" });
    expect(await prisma.viaje.count({ where: { liquidacionId: { not: null } } })).toBe(0);
    const nueva = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    await cambiarEstadoLiquidacion(nueva, "REVISADA", actor);
    await cambiarEstadoLiquidacion(nueva, "APROBADA", actor);
    const banco = await prisma.cuentaTesoreria.create({ data: { nombre: "Banco liquidaciones", tipo: "BANCO" } });
    await cambiarEstadoLiquidacion(nueva, "PAGADA", actor, { fechaPago: d("2026-10-02"), medioPago: "Transferencia", cuentaId: banco.id });
    // El pago sale del banco (movimiento automático) sin volver a contarse como gasto
    const liq = await prisma.liquidacion.findUniqueOrThrow({ where: { id: nueva } });
    const mov = await prisma.movimientoTesoreria.findFirstOrThrow({ where: { liquidacionId: nueva } });
    expect([mov.tipo, mov.importe.toString(), mov.cuentaId]).toEqual(["LIQUIDACION", liq.total.neg().toString(), banco.id]);
    await expect(cambiarEstadoLiquidacion(nueva, "ANULADA", actor, { observacion: "x" })).rejects.toThrow();
    const hist = await prisma.historialLiquidacion.findMany({ where: { liquidacionId: nueva } });
    expect(hist.map((h) => h.estado)).toEqual(["BORRADOR", "REVISADA", "APROBADA", "PAGADA"]);
    const pdf = await pdfLiquidacion(nueva);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("sueldo fijo + comisión: suma el sueldo una vez y la comisión de cada viaje", async () => {
    await prisma.chofer.update({ where: { id: ctx.ch }, data: { modalidadLiquidacion: "SUELDO_FIJO_COMISION", sueldoFijo: "650000" } });
    await viajeFinalizado({ tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "12500" }); // 30 t × 12500 = 375000 × 8 %
    const id = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    const l = await prisma.liquidacion.findUniqueOrThrow({ where: { id }, include: { items: true } });
    expect([l.sueldo.toString(), l.comision.toString(), l.total.toString()]).toEqual(["650000", "30000", "680000"]);
    expect(l.items.filter((i) => i.tipo === "SUELDO")).toHaveLength(1);
    // solo sueldo (sin viajes en el período) también se puede liquidar
    const id2 = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-10-01"), hasta: d("2026-10-31") }, actor);
    expect((await prisma.liquidacion.findUniqueOrThrow({ where: { id: id2 } })).total.toString()).toBe("650000");
  });

  it("FB-323: un viaje finalizado se corrige hasta que entra en una liquidación", async () => {
    const id = await viajeFinalizado();
    const ok = await guardarViaje(viaje({ toneladas: "31", observaciones: "corregido" }), id, actor);
    expect(ok).toMatchObject({ ok: true });
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id } });
    expect([v.estado, Number(v.toneladas), v.observaciones]).toEqual(["FINALIZADO", 31, "corregido"]);
    const liq = await crearLiquidacion({ choferId: ctx.ch, desde: d("2026-09-01"), hasta: d("2026-09-30") }, actor);
    expect(await guardarViaje(viaje({ toneladas: "32" }), id, actor)).toMatchObject({ ok: false, errores: { _: expect.stringMatching(/liquidación L-/) } });
    await cambiarEstadoLiquidacion(liq, "ANULADA", actor, { observacion: "prueba" });
    expect(await guardarViaje(viaje({ toneladas: "32" }), id, actor)).toMatchObject({ ok: true });
  });
});
