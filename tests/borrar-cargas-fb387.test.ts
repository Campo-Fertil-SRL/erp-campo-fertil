import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { borrarCargasDefinitivo, borrarMovimientosAcopio, crearAcopio, ingresoAcopio, salidaAcopio } from "@/lib/flota/acopio";
import { adminId, limpiar } from "./helpers";

describe("FB-387: borrar cargas definitivamente", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  async function base() {
    const r = await crearAcopio({ nombre: "Tanque" }, actor);
    if (!r.ok) throw new Error(r.error);
    const c = await crearAcopio({ nombre: "Cisterna" }, actor);
    if (!c.ok) throw new Error(c.error);
    await prisma.acopioCombustible.update({ where: { id: c.id }, data: { tipo: "CISTERNA" } });
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } });
    expect(await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "1000" }, actor)).toMatchObject({ ok: true });
    return { acopioId: r.id, cisternaId: c.id, eq };
  }

  it("borra salidas (devuelve litros), su carga, el par de la cisterna y el ingreso, del más nuevo al más viejo", async () => {
    const { acopioId, cisternaId, eq } = await base();
    expect(await salidaAcopio(acopioId, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO", equipoId: String(eq.id) }, actor)).toMatchObject({ ok: true });
    expect(await salidaAcopio(acopioId, { fecha: "2026-12-03", litros: "200", destino: "CISTERNA", cisternaId: String(cisternaId) }, actor)).toMatchObject({ ok: true });
    expect(await prisma.cargaCombustible.count()).toBe(1);
    const ids = (await prisma.movimientoAcopio.findMany({ where: { acopioId } })).map((m) => m.id);
    const r = await borrarMovimientosAcopio(ids, actor);
    expect(r).toEqual({ borrados: 3, errores: [] });
    expect(await prisma.movimientoAcopio.count()).toBe(0);
    expect(await prisma.cargaCombustible.count()).toBe(0);
    const [t, c] = await Promise.all([prisma.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } }), prisma.acopioCombustible.findUniqueOrThrow({ where: { id: cisternaId } })]);
    expect([Number(t.litros), Number(c.litros)]).toEqual([0, 0]);
    expect(await prisma.auditoria.count({ where: { operacion: "ELIMINAR", modulo: "combustible" } })).toBe(3);
  });

  it("no borra un ingreso cuyos litros ya se usaron (si no se eligió también la salida)", async () => {
    const { acopioId, eq } = await base();
    await salidaAcopio(acopioId, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO", equipoId: String(eq.id) }, actor);
    const ing = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "INGRESO" } });
    const r = await borrarMovimientosAcopio([ing.id], actor);
    expect(r.borrados).toBe(0);
    expect(r.errores[0]).toMatch(/negativos/);
    expect(await prisma.movimientoAcopio.count()).toBe(2);
  });

  it("desde Combustible: la del acopio devuelve los litros y la suelta se borra sola", async () => {
    const { acopioId, eq } = await base();
    await salidaAcopio(acopioId, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO", equipoId: String(eq.id) }, actor);
    const delAcopio = await prisma.cargaCombustible.findFirstOrThrow();
    const suelta = await prisma.cargaCombustible.create({ data: { fecha: new Date("2026-12-04T00:00:00Z"), equipoId: eq.id, litros: "50", precioLitro: "1000", importe: "50000" } as never });
    const r = await borrarCargasDefinitivo([delAcopio.id, suelta.id], actor);
    expect(r).toEqual({ borrados: 2, errores: [] });
    expect(await prisma.cargaCombustible.count()).toBe(0);
    expect(await prisma.movimientoAcopio.count()).toBe(1); // queda el ingreso
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } })).litros)).toBe(1000);
  });
});
