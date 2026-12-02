import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ajusteAcopio, anularMovimientoAcopio, crearAcopio, ingresoAcopio, salidaAcopio } from "@/lib/flota/acopio";
import { adminId, limpiar } from "./helpers";

describe("FB-314: acopio de combustible", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  const acopio = async () => prisma.acopioCombustible.findFirstOrThrow();

  it("ingresos con costo promedio, salidas a equipo / campo / otro, ajuste y anulación", async () => {
    const r = await crearAcopio({ nombre: " Tanque  campo " }, actor);
    if (!r.ok) throw new Error(r.error);
    expect(await crearAcopio({ nombre: "tanque campo" }, actor)).toMatchObject({ ok: false });
    expect(await ingresoAcopio(r.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "1000" }, actor)).toEqual({ ok: true });
    expect(await ingresoAcopio(r.id, { fecha: "2026-12-02", litros: "1000", precioLitro: "1200" }, actor)).toEqual({ ok: true });
    let a = await acopio();
    expect(Number(a.litros)).toBe(2000);
    expect(Number(a.costoPromedio)).toBe(1100);

    // Equipo: queda como carga de combustible del equipo al costo promedio
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO" }, actor)).toMatchObject({ ok: false, error: /equipo/ });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "5000", destino: "OTRO", destinoTexto: "x" }, actor)).toMatchObject({ ok: false, error: /No alcanza/ });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO", equipoId: String(eq.id) }, actor)).toMatchObject({ ok: true });
    const carga = await prisma.cargaCombustible.findFirstOrThrow();
    expect([Number(carga.litros), Number(carga.precioLitro), carga.equipoId]).toEqual([300, 1100, eq.id]);

    // Campo sin siembras: la salida queda igual, con aviso
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza" } as never });
    const rc = await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "200", destino: "CAMPO", campoId: String(campo.id) }, actor);
    expect(rc).toMatchObject({ ok: true, aviso: expect.stringMatching(/No se cargó como gasto/) });
    expect(await prisma.categoriaGasto.count({ where: { nombre: "Combustible" } })).toBe(1);

    // Otro uso
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "100", destino: "OTRO" }, actor)).toMatchObject({ ok: false });
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "100", destino: "OTRO", destinoTexto: "Camioneta contratista AA111BB" }, actor)).toMatchObject({ ok: true });
    a = await acopio();
    expect(Number(a.litros)).toBe(1400);

    // Ajuste por medición
    expect(await ajusteAcopio(r.id, { fecha: "2026-12-03", litrosMedidos: "1390" }, actor)).toMatchObject({ ok: false });
    expect(await ajusteAcopio(r.id, { fecha: "2026-12-03", litrosMedidos: "1390", motivo: "varilla" }, actor)).toEqual({ ok: true });
    expect(Number((await acopio()).litros)).toBe(1390);

    // Anular la salida al equipo: vuelven los litros y se anula la carga
    const mov = await prisma.movimientoAcopio.findFirstOrThrow({ where: { destino: "EQUIPO" } });
    expect(await anularMovimientoAcopio(mov.id, actor)).toMatchObject({ ok: true });
    expect(Number((await acopio()).litros)).toBe(1690);
    expect((await prisma.cargaCombustible.findFirstOrThrow()).activo).toBe(false);
    expect(await anularMovimientoAcopio(mov.id, actor)).toMatchObject({ ok: false });

    // No se puede anular un ingreso si ya se usaron esos litros
    await salidaAcopio(r.id, { fecha: "2026-12-03", litros: "1500", destino: "OTRO", destinoTexto: "x" }, actor);
    const ing = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "INGRESO" }, orderBy: { id: "asc" } });
    expect(await anularMovimientoAcopio(ing.id, actor)).toMatchObject({ ok: false, error: /negativos/ });
  });
});
