import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adelantosSinCaja, anularMovimiento, asociarAdelantosCaja, egresoCajaImputado, movimientosCuenta } from "@/lib/finanzas/tesoreria";
import { anularAdelanto } from "@/lib/liquidaciones";
import { extractoChofer } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";
import { permisosInicialesDeRol } from "@/lib/permisos-catalogo";

describe("FB-282: caja de la oficina con egresos imputados", () => {
  const ctx = { actor: 0, caja: 0, chofer: 0, equipo: 0, cat: 0 };
  beforeEach(async () => {
    await limpiar();
    ctx.actor = await adminId();
    ctx.caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja oficina", tipo: "CAJA" } })).id;
    ctx.chofer = (await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456" } })).id;
    const tc = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    ctx.equipo = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tc.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } })).id;
    ctx.cat = (await prisma.categoriaGastoFlota.findFirstOrThrow({ where: { activo: true } })).id;
  });
  const base = () => ({ fecha: "2026-11-20", cuentaId: String(ctx.caja), importe: "50000", descripcion: "Adelanto viaje" });

  it("el egreso a un adelanto crea el adelanto (cuenta corriente del chofer) y resta de la caja", async () => {
    const r = await egresoCajaImputado({ ...base(), destino: "ADELANTO", choferId: String(ctx.chofer) }, ctx.actor);
    expect(r.ok).toBe(true);
    const a = await prisma.adelantoChofer.findFirstOrThrow({ include: { movimientoTesoreria: true } });
    expect(a).toMatchObject({ choferId: ctx.chofer, medio: "EFECTIVO", anulado: false });
    expect(a.importe.toString()).toBe("50000");
    expect(a.movimientoTesoreria).toMatchObject({ tipo: "ADELANTO", cuentaId: ctx.caja });
    expect(a.movimientoTesoreria!.importe.toString()).toBe("-50000");
    expect((await extractoChofer(ctx.chofer)).saldo.toString()).toBe("-50000");
    expect((await movimientosCuenta(ctx.caja, null, null)).actual.toString()).toBe("-50000");
  });

  it("anular desde la caja anula el adelanto, y anular el adelanto anula el movimiento de la caja", async () => {
    await egresoCajaImputado({ ...base(), destino: "ADELANTO", choferId: String(ctx.chofer) }, ctx.actor);
    const m = await prisma.movimientoTesoreria.findFirstOrThrow();
    expect((await anularMovimiento(m.id, "error de carga", ctx.actor)).ok).toBe(true);
    expect((await prisma.adelantoChofer.findFirstOrThrow()).anulado).toBe(true);

    await egresoCajaImputado({ ...base(), destino: "ADELANTO", choferId: String(ctx.chofer) }, ctx.actor);
    const a2 = await prisma.adelantoChofer.findFirstOrThrow({ where: { anulado: false } });
    await anularAdelanto(a2.id, ctx.actor, "duplicado");
    expect((await prisma.movimientoTesoreria.findFirstOrThrow({ where: { adelantoId: a2.id } })).anulado).toBe(true);
    expect((await movimientosCuenta(ctx.caja, null, null)).actual.toString()).toBe("0");
  });

  it("un adelanto ya descontado en una liquidación no se puede anular desde la caja", async () => {
    await egresoCajaImputado({ ...base(), destino: "ADELANTO", choferId: String(ctx.chofer) }, ctx.actor);
    const a = await prisma.adelantoChofer.findFirstOrThrow();
    const liq = await prisma.liquidacion.create({ data: { choferId: ctx.chofer, desde: new Date("2026-11-01"), hasta: new Date("2026-11-30") } });
    await prisma.adelantoChofer.update({ where: { id: a.id }, data: { liquidacionId: liq.id } });
    const m = await prisma.movimientoTesoreria.findFirstOrThrow();
    expect((await anularMovimiento(m.id, "x", ctx.actor)).ok).toBe(false);
    expect((await prisma.adelantoChofer.findFirstOrThrow()).anulado).toBe(false);
  });

  it("el egreso a un gasto de equipo crea el gasto del camión y se desactiva al anular", async () => {
    const r = await egresoCajaImputado({ ...base(), descripcion: "Gomería", destino: "GASTO_EQUIPO", equipoId: String(ctx.equipo), categoriaGastoId: String(ctx.cat), numeroFactura: "A-1" }, ctx.actor);
    expect(r.ok).toBe(true);
    const gf = await prisma.gastoFlota.findFirstOrThrow({ include: { movimientoTesoreria: true } });
    expect(gf).toMatchObject({ equipoId: ctx.equipo, categoriaId: ctx.cat, activo: true });
    expect(gf.movimientoTesoreria).toMatchObject({ tipo: "GASTO_EQUIPO" });
    expect((await anularMovimiento(gf.movimientoTesoreria!.id, "mal cargado", ctx.actor)).ok).toBe(true);
    expect((await prisma.gastoFlota.findFirstOrThrow()).activo).toBe(false);
  });

  it("valida chofer, equipo, categoría e importe", async () => {
    expect((await egresoCajaImputado({ ...base(), destino: "ADELANTO" }, ctx.actor)).ok).toBe(false);
    expect((await egresoCajaImputado({ ...base(), destino: "GASTO_EQUIPO", equipoId: String(ctx.equipo) }, ctx.actor)).ok).toBe(false);
    expect((await egresoCajaImputado({ ...base(), importe: "0", destino: "ADELANTO", choferId: String(ctx.chofer) }, ctx.actor)).ok).toBe(false);
    expect(await prisma.movimientoTesoreria.count()).toBe(0);
  });

  it("FB-283: asocia a la caja adelantos ya cargados, con su fecha; anular el movimiento solo los desasocia", async () => {
    const mk = (n: number, f: string, imp: string) => prisma.adelantoChofer.create({ data: { numero: n, choferId: ctx.chofer, fecha: new Date(f), importe: imp, concepto: `Ad ${n}`, medio: "EFECTIVO" } });
    const a1 = await mk(1, "2026-11-10", "10000"), a2 = await mk(2, "2026-11-17", "20000"), a3 = await mk(3, "2026-11-18", "5000");
    await prisma.adelantoChofer.update({ where: { id: a3.id }, data: { anulado: true } });
    expect((await adelantosSinCaja(new Date("2026-11-15"))).map((a) => a.id)).toEqual([a2.id]);
    expect((await adelantosSinCaja(new Date("2026-11-01"))).map((a) => a.id)).toEqual([a1.id, a2.id]);

    expect((await asociarAdelantosCaja(ctx.caja, [a1.id, a3.id], ctx.actor)).ok).toBe(false); // anulado: no asocia ninguno
    expect(await prisma.movimientoTesoreria.count()).toBe(0);
    const r = await asociarAdelantosCaja(ctx.caja, [a2.id, a1.id], ctx.actor);
    expect(r).toMatchObject({ ok: true, cantidad: 2, total: "30000" });
    const movs = await prisma.movimientoTesoreria.findMany({ orderBy: { fecha: "asc" } });
    expect(movs.map((m) => [m.fecha.toISOString().slice(0, 10), m.importe.toString(), m.adelantoId, m.adelantoAsociado])).toEqual([["2026-11-10", "-10000", a1.id, true], ["2026-11-17", "-20000", a2.id, true]]);
    expect((await asociarAdelantosCaja(ctx.caja, [a1.id], ctx.actor)).ok).toBe(false); // ya está en una caja
    expect((await adelantosSinCaja(new Date("2026-11-01"))).length).toBe(0);
    expect((await extractoChofer(ctx.chofer)).saldo.toString()).toBe("-30000"); // la cuenta del chofer no cambia

    expect((await anularMovimiento(movs[0].id, "era de otra caja", ctx.actor)).ok).toBe(true);
    expect((await prisma.adelantoChofer.findUniqueOrThrow({ where: { id: a1.id } })).anulado).toBe(false);
    expect((await adelantosSinCaja(new Date("2026-11-01"))).map((a) => a.id)).toEqual([a1.id]); // se puede volver a asociar
    expect((await asociarAdelantosCaja(ctx.caja, [a1.id], ctx.actor)).ok).toBe(true);
  });

  it("FB-283: asociar adelantos es solo del Administrador", () => {
    expect(permisosInicialesDeRol("ADMINISTRADOR")).toContain("tesoreria.configurar");
    for (const r of ["ADMINISTRACION", "LOGISTICA", "CONSULTA", "CAMPO"]) expect(permisosInicialesDeRol(r)).not.toContain("tesoreria.configurar");
  });

  it("FB-288: «Gastos» Peaje / Playa / Otro: siempre gasto del equipo; Playa por CTG queda en el camión y el viaje; no toca la cuenta del chofer", async () => {
    const { viajePorCtg } = await import("@/lib/viajes/porCtg");
    const { extractoChofer } = await import("@/lib/choferes/cuentaCorriente");
    const o = (await prisma.lugar.create({ data: { nombre: "Campo" } })).id, d = (await prisma.lugar.create({ data: { nombre: "Puerto" } })).id;
    const cli = (await prisma.cliente.create({ data: { razonSocial: "Acopio SA" } })).id;
    await prisma.equipo.update({ where: { id: ctx.equipo }, data: { patente: "AB123CD" } });
    const v = await prisma.viaje.create({ data: { fecha: new Date("2026-11-20"), clienteId: cli, origenId: o, destinoId: d, camionId: ctx.equipo, choferId: ctx.chofer, cartaPorte: "10100012345" } });
    expect(await viajePorCtg("101-0001-2345")).toMatchObject({ id: v.id, camionId: ctx.equipo, camion: "AB123CD", chofer: "Gómez, Raúl", recorrido: "Campo → Puerto" });
    expect(await viajePorCtg("999")).toBeNull();
    // Playa: con CTG
    expect((await egresoCajaImputado({ ...base(), destino: "GASTO_EQUIPO", tipoGasto: "PLAYA", ctg: "999999" }, ctx.actor)).ok).toBe(false);
    const r = await egresoCajaImputado({ ...base(), importe: "12000", descripcion: "Playa puerto", destino: "GASTO_EQUIPO", tipoGasto: "PLAYA", ctg: "10100012345" }, ctx.actor);
    expect(r.ok).toBe(true);
    const playa = await prisma.gastoFlota.findFirstOrThrow({ where: { categoria: "PLAYA" }, include: { movimientoTesoreria: true } });
    expect(playa).toMatchObject({ equipoId: ctx.equipo, viajeId: v.id, activo: true });
    expect(playa.descripcion).toContain("Gómez, Raúl");
    expect(playa.movimientoTesoreria!.descripcion).toContain("AB123CD");
    // Peaje: pide dominio (el chofer es opcional y solo un dato)
    expect((await egresoCajaImputado({ ...base(), destino: "GASTO_EQUIPO", tipoGasto: "PEAJE" }, ctx.actor)).ok).toBe(false);
    expect((await egresoCajaImputado({ ...base(), importe: "3000", descripcion: "Peaje Ruta 33", destino: "GASTO_EQUIPO", tipoGasto: "PEAJE", equipoId: String(ctx.equipo), choferId: String(ctx.chofer) }, ctx.actor)).ok).toBe(true);
    const peaje = await prisma.gastoFlota.findFirstOrThrow({ where: { categoria: "PEAJE" } });
    expect(peaje).toMatchObject({ equipoId: ctx.equipo, viajeId: null });
    expect(await prisma.adelantoChofer.count()).toBe(0);
    expect((await extractoChofer(ctx.chofer)).saldo.toString()).toBe("0"); // no toca la cuenta del chofer
    expect((await movimientosCuenta(ctx.caja, null, null)).actual.toString()).toBe("-15000");
    // Anular desde la caja desactiva el gasto
    expect((await anularMovimiento(playa.movimientoTesoreria!.id, "mal cargado", ctx.actor)).ok).toBe(true);
    expect((await prisma.gastoFlota.findUniqueOrThrow({ where: { id: playa.id } })).activo).toBe(false);
  });
});
