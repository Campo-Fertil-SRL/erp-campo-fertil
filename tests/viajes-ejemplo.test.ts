import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cargarViajesEjemplo, borrarViajesEjemplo, hayViajesEjemplo } from "@/lib/viajes/ejemplos";
import { crearLiquidacion, cambiarEstadoLiquidacion, actualizarMontos } from "@/lib/liquidaciones";
import { Decimal } from "decimal.js";
import { limpiar, adminId } from "./helpers";

describe("viajes de ejemplo para ver comisiones (FB-016)", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    ctx.disp = disp.id;
    ctx.cam = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } })).id;
    ctx.porc = (await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "1", porcentajeComision: "8", modalidadLiquidacion: "PORCENTAJE_FACTURACION" } })).id;
    ctx.tn = (await prisma.chofer.create({ data: { apellido: "Sosa", nombre: "Diego", dni: "2", modalidadLiquidacion: "POR_TONELADA" } })).id;
    ctx.fijo = (await prisma.chofer.create({ data: { apellido: "Acosta", nombre: "Walter", dni: "3", modalidadLiquidacion: "SUELDO_FIJO", sueldoFijo: "900000" } })).id;
    await prisma.reglaComisionChofer.create({ data: { nombre: "Sosa por tonelada", base: "TONELADA", valor: "2800", choferId: ctx.tn, vigenciaDesde: new Date("2020-01-01") } });
    ctx.uni = (await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: ctx.cam, choferId: ctx.porc } })).id;
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Acopio Real SA" } })).id;
    await prisma.lugar.create({ data: { nombre: "Villaguay" } });
    await prisma.lugar.create({ data: { nombre: "Rosario (puerto)" } });
  });

  it("carga 4 viajes finalizados por chofer con el % de su ficha (o un valor de ejemplo), sin tocar los camiones", async () => {
    const r = await cargarViajesEjemplo(actor);
    expect(r.ok).toBe(true);
    const viajes = await prisma.viaje.findMany({ where: { esDemo: true } });
    expect(viajes).toHaveLength(12);
    expect(viajes.every((v) => v.estado === "FINALIZADO" && v.observaciones?.startsWith("[EJEMPLO]"))).toBe(true);
    const de = (ch: number) => viajes.filter((v) => v.choferId === ch);
    // Tarifa del chofer = la del cliente (monto); comisión estimada = 8 % de la ficha sobre ese monto (FB-033)
    for (const v of de(ctx.porc)) expect([v.importeChofer.toString(), v.comisionImporte.toString()]).toEqual([v.importe.toString(), v.importeChofer.mul(0.08).toDecimalPlaces(2).toString()]);
    // Sin % en la ficha: comisión 0 hasta que se cargue (se aplica en la liquidación)
    for (const v of de(ctx.tn)) { expect(v.comisionBase).toBe("PORCENTAJE_TARIFA"); expect(v.comisionImporte.toString()).toBe("0"); }
    // Sueldo fijo: sin comisión por viaje
    for (const v of de(ctx.fijo)) expect(v.comisionImporte.toString()).toBe("0");
    expect((await prisma.equipo.findUniqueOrThrow({ where: { id: ctx.cam } })).estadoId).toBe(ctx.disp);
    expect(await prisma.historialEstadoEquipo.count()).toBe(0);
    expect((await cargarViajesEjemplo(actor)).ok).toBe(false); // no se duplican
  });

  it("sin equipos armados usa los tractores cargados; sin tractores avisa qué falta", async () => {
    await prisma.unidad.deleteMany();
    const r = await cargarViajesEjemplo(actor);
    expect(r.ok).toBe(true);
    const viajes = await prisma.viaje.findMany({ where: { esDemo: true } });
    expect(viajes.every((v) => v.camionId === ctx.cam && v.unidadId === null && v.cartaPorte?.startsWith("EJ-"))).toBe(true);
    expect(new Set(viajes.map((v) => v.cartaPorte)).size).toBe(viajes.length);
    await borrarViajesEjemplo(actor);
    await prisma.equipo.updateMany({ data: { activo: false } });
    expect(await cargarViajesEjemplo(actor)).toMatchObject({ ok: false, mensaje: expect.stringContaining("tractores") });
  });

  it("se liquidan como cualquier viaje y se borran solo después de anular la liquidación, sin tocar viajes reales", async () => {
    const real = await prisma.viaje.create({ data: { fecha: new Date(), clienteId: ctx.cli, origenId: (await prisma.lugar.findFirstOrThrow()).id, destinoId: (await prisma.lugar.findFirstOrThrow({ skip: 1 })).id, estado: "PENDIENTE" } });
    await cargarViajesEjemplo(actor);
    const hoy = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const liq = await crearLiquidacion({ choferId: ctx.porc, desde: new Date(hoy.getTime() - 60 * 86400000), hasta: hoy }, actor);
    expect(await prisma.viaje.count({ where: { liquidacionId: liq } })).toBe(4);
    const r1 = await borrarViajesEjemplo(actor);
    expect(r1.ok).toBe(false);
    expect(r1.mensaje).toMatch(/liquidación/);
    expect(await hayViajesEjemplo()).toBe(true);
    await cambiarEstadoLiquidacion(liq, "ANULADA", actor, { observacion: "Era de prueba" });
    expect((await borrarViajesEjemplo(actor)).ok).toBe(true);
    expect(await hayViajesEjemplo()).toBe(false);
    expect(await prisma.viaje.findUnique({ where: { id: real.id } })).not.toBeNull();
    expect(await prisma.liquidacionItem.count({ where: { viajeId: { not: null }, tipo: "VIAJE" } })).toBe(0);
  });

  it("actualizar montos: el % cargado en la ficha DESPUÉS de liquidar recalcula viajes y liquidación en Borrador (FB-028)", async () => {
    await prisma.chofer.update({ where: { id: ctx.tn }, data: { modalidadLiquidacion: "PORCENTAJE_FACTURACION" } });
    await prisma.chofer.update({ where: { id: ctx.tn }, data: { porcentajeComision: "12" } });
    await cargarViajesEjemplo(actor); // Sosa con 12 % en la ficha
    const hoy = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const liq = await crearLiquidacion({ choferId: ctx.tn, desde: new Date(hoy.getTime() - 60 * 86400000), hasta: hoy }, actor);
    const antes = await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq } });
    const base = new Decimal(antes.facturacion.toString()); // suma de las tarifas del chofer
    const viajes0 = await prisma.viaje.findMany({ where: { liquidacionId: liq } });
    expect(antes.comision.toString()).toBe(viajes0.reduce((a, v) => a.add(new Decimal(v.importeChofer.toString()).mul(0.12).toDecimalPlaces(2)), new Decimal(0)).toString());
    expect(base.gt(0)).toBe(true);
    // Se carga el % y el sueldo fijo en la ficha después de crear la liquidación
    await prisma.chofer.update({ where: { id: ctx.tn }, data: { porcentajeComision: "7", modalidadLiquidacion: "SUELDO_FIJO_COMISION", sueldoFijo: "500000" } });
    const r = await actualizarMontos(liq, actor);
    expect(r.viajesCambiados).toBe(4);
    const despues = await prisma.liquidacion.findUniqueOrThrow({ where: { id: liq }, include: { items: true } });
    const viajes = await prisma.viaje.findMany({ where: { liquidacionId: liq } });
    for (const v of viajes) expect([v.comisionBase, v.comisionValor?.toString(), v.comisionImporte.toString()]).toEqual(["PORCENTAJE_TARIFA", "7", new Decimal(v.importeChofer.toString()).mul(0.07).toDecimalPlaces(2).toString()]);
    const comision = viajes.reduce((a, v) => a.add(v.comisionImporte.toString()), new Decimal(0));
    expect(despues.comision.toString()).toBe(comision.toString());
    expect(despues.sueldo.toString()).toBe("500000");
    expect(despues.total.toString()).toBe(comision.add(500000).toString());
    expect(await prisma.auditoria.count({ where: { modulo: "viajes", operacion: "EDITAR" } })).toBe(4);
    // Sin cambios nuevos no cambia nada; revisada o aprobada ya no se actualiza
    expect((await actualizarMontos(liq, actor)).viajesCambiados).toBe(0);
    await cambiarEstadoLiquidacion(liq, "REVISADA", actor);
    await expect(actualizarMontos(liq, actor)).rejects.toThrow("Borrador");
  });
});
