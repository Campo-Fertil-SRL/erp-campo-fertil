import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ajusteAcopio, anularMovimientoAcopio, borrarAcopio, cambiarTipoAcopio, corregirMovimientoAcopio, crearAcopio, ingresoAcopio, salidaAcopio, valoresDeMovimiento } from "@/lib/flota/acopio";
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
    expect(await salidaAcopio(r.id, { fecha: "2026-12-02", litros: "300", destino: "EQUIPO", equipoId: String(eq.id), responsable: " Juan  Pérez " }, actor)).toMatchObject({ ok: true });
    const carga = await prisma.cargaCombustible.findFirstOrThrow();
    expect([Number(carga.litros), Number(carga.precioLitro), carga.equipoId]).toEqual([300, 1100, eq.id]);
    expect(carga.observaciones).toBe("Responsable: Juan Pérez"); // FB-337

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

  it("FB-322: salida a una cisterna = ingreso en la cisterna al mismo costo; la cisterna informa su uso; se anulan juntos", async () => {
    const t = await crearAcopio({ nombre: "Tanque central" }, actor); if (!t.ok) throw new Error(t.error);
    const c = await crearAcopio({ nombre: "Cisterna 1", tipo: "CISTERNA" }, actor); if (!c.ok) throw new Error(c.error);
    await ingresoAcopio(t.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "1000" }, actor);
    expect(await salidaAcopio(t.id, { fecha: "2026-12-02", litros: "100", destino: "CISTERNA" }, actor)).toMatchObject({ ok: false, error: /cisterna/ });
    expect(await salidaAcopio(t.id, { fecha: "2026-12-02", litros: "100", destino: "CISTERNA", cisternaId: String(t.id) }, actor)).toMatchObject({ ok: false });
    expect(await salidaAcopio(t.id, { fecha: "2026-12-02", litros: "400", destino: "CISTERNA", cisternaId: String(c.id) }, actor)).toMatchObject({ ok: true });
    const [tq, ci] = [await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } }), await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: c.id } })];
    expect([Number(tq.litros), Number(ci.litros), Number(ci.costoPromedio)]).toEqual([600, 400, 1000]);
    const ing = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: c.id, tipo: "INGRESO" } });
    const sal = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: t.id, tipo: "SALIDA" } });
    expect([ing.vinculadoId, sal.vinculadoId, sal.cisternaId]).toEqual([sal.id, ing.id, c.id]);
    // La cisterna informa su uso
    expect(await salidaAcopio(c.id, { fecha: "2026-12-03", litros: "150", destino: "OTRO", destinoTexto: "Cosechadora contratista" }, actor)).toMatchObject({ ok: true });
    // Anular la salida del tanque no se puede si la cisterna ya no tiene esos litros
    expect(await anularMovimientoAcopio(sal.id, actor)).toMatchObject({ ok: false, error: /Cisterna 1/ });
    const uso = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: c.id, tipo: "SALIDA" } });
    await anularMovimientoAcopio(uso.id, actor);
    // Anulando el ingreso de la cisterna se anula también la salida del tanque
    expect(await anularMovimientoAcopio(ing.id, actor)).toMatchObject({ ok: true });
    expect((await prisma.movimientoAcopio.findUniqueOrThrow({ where: { id: sal.id } })).anulado).toBe(true);
    const [tq2, ci2] = [await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } }), await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: c.id } })];
    expect([Number(tq2.litros), Number(ci2.litros)]).toEqual([1000, 0]);
  });

  it("FB-339: se borra solo si no tiene movimientos; tanque ↔ cisterna", async () => {
    const t = await crearAcopio({ nombre: "Vacío" }, actor); if (!t.ok) throw new Error(t.error);
    const c = await crearAcopio({ nombre: "Con litros" }, actor); if (!c.ok) throw new Error(c.error);
    await ingresoAcopio(c.id, { fecha: "2026-12-01", litros: "10", precioLitro: "1000" }, actor);
    expect(await cambiarTipoAcopio(t.id, actor)).toEqual({ ok: true, tipo: "CISTERNA" });
    expect(await borrarAcopio(c.id, actor)).toMatchObject({ ok: false, error: /movimientos/ });
    expect(await borrarAcopio(t.id, actor)).toEqual({ ok: true });
    expect(await prisma.acopioCombustible.count()).toBe(1);
  });

  it("FB-340: corregir un ingreso o una salida; si la corrección no se puede, el original queda", async () => {
    const t = await crearAcopio({ nombre: "Corr" }, actor); if (!t.ok) throw new Error(t.error);
    await ingresoAcopio(t.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "1000" }, actor);
    await salidaAcopio(t.id, { fecha: "2026-12-02", litros: "60", destino: "OTRO", destinoTexto: "camioneta abel" }, actor);
    const sal = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "SALIDA" } });
    expect((await valoresDeMovimiento(sal.id))?.valores).toMatchObject({ litros: "60", destino: "OTRO", destinoTexto: "camioneta abel" });
    // Corrige: 63 litros en vez de 60
    expect(await corregirMovimientoAcopio(sal.id, { fecha: "2026-12-02", litros: "63", destino: "OTRO", destinoTexto: "camioneta abel" }, actor)).toMatchObject({ ok: true });
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } })).litros)).toBe(937);
    expect((await prisma.movimientoAcopio.findUniqueOrThrow({ where: { id: sal.id } })).anulado).toBe(true);
    // Una corrección imposible (más litros de los que hay): el original vuelve a quedar
    const nueva = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "SALIDA", anulado: false } });
    const r = await corregirMovimientoAcopio(nueva.id, { fecha: "2026-12-02", litros: "5000", destino: "OTRO", destinoTexto: "x" }, actor);
    expect(r).toMatchObject({ ok: false, error: /quedó como estaba/ });
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } })).litros)).toBe(937);
    // El ingreso también se corrige (precio)
    const ing = await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "INGRESO" } });
    expect(await corregirMovimientoAcopio(ing.id, { fecha: "2026-12-01", litros: "1000", precioLitro: "1100" }, actor)).toMatchObject({ ok: true });
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } })).litros)).toBe(937);
    // Litros del ingreso: el saldo del acopio y el de los movimientos siguientes cambian por la diferencia
    expect(await corregirMovimientoAcopio(ing.id, { fecha: "2026-12-01", litros: "1100", precioLitro: "1100" }, actor)).toMatchObject({ ok: true });
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: t.id } })).litros)).toBe(1037);
    expect(Number((await prisma.movimientoAcopio.findFirstOrThrow({ where: { tipo: "SALIDA", anulado: false } })).saldoLitros)).toBe(1037);
    expect(await corregirMovimientoAcopio(ing.id, { fecha: "2026-12-01", litros: "10", precioLitro: "1100" }, actor)).toMatchObject({ ok: false, error: /No alcanza/ });
  });
});
