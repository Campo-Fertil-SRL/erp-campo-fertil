// FB-379: ingreso de combustible por canje de cereal y cuenta del canje por proveedor.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularMovimientoAcopio, corregirMovimientoAcopio, crearAcopio, ingresoAcopio } from "@/lib/flota/acopio";
import { anularEntregaCanje, registrarEntregaCanje, saldosCanje } from "@/lib/flota/canjes";
import { adminId, limpiar } from "./helpers";

describe("FB-379: canje de cereal por combustible", () => {
  let u = 0;
  beforeEach(async () => { await limpiar(); u = await adminId(); });

  it("el ingreso por canje toma el precio por litro de toneladas × precio ÷ litros y suma a la cuenta; la entrega resta", async () => {
    const a = await crearAcopio({ nombre: "Tanque canje" }, u);
    if (!a.ok) throw new Error(a.error);
    const prov = await prisma.proveedor.create({ data: { razonSocial: "YPF Agro FB379" } });
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const base = { fecha: "2026-12-01", litros: "10.000", canje: "1", cultivoId: String(soja.id), toneladas: "40", precioTonelada: "600.000" };
    expect(await ingresoAcopio(a.id, base, u)).toMatchObject({ ok: false, error: /proveedor/ });
    expect(await ingresoAcopio(a.id, { ...base, proveedorId: String(prov.id), toneladas: "" }, u)).toMatchObject({ ok: false, error: /Toneladas/ });
    expect(await ingresoAcopio(a.id, { ...base, proveedorId: String(prov.id) }, u)).toEqual({ ok: true });
    const ac = await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: a.id } });
    expect([Number(ac.litros), Number(ac.costoPromedio)]).toEqual([10000, 2400]); // 40 t × 600.000 = 24.000.000 ÷ 10.000 l
    const mov = await prisma.movimientoAcopio.findFirstOrThrow({ where: { acopioId: a.id } });
    expect(Number(mov.importe)).toBe(24000000);
    expect(await corregirMovimientoAcopio(mov.id, { fecha: "2026-12-01", litros: "1", precioLitro: "1" }, u)).toMatchObject({ ok: false, error: /canje/ });
    // Entrega de 25 t a 620.000 = 15.500.000
    const e = await registrarEntregaCanje({ fecha: "2026-12-05", proveedorId: String(prov.id), cultivoId: String(soja.id), toneladas: "25", precioTonelada: "620000" }, u);
    if (!e.ok) throw new Error(e.error);
    const [s] = await saldosCanje();
    expect([s.recibido.toNumber(), s.entregado.toNumber(), s.saldo.toNumber(), s.toneladas.get("Soja")?.toNumber()]).toEqual([24000000, 15500000, 8500000, 15]);
    // Anular la entrega y el ingreso
    expect((await anularEntregaCanje(e.id, u)).ok).toBe(true);
    expect((await anularMovimientoAcopio(mov.id, u)).ok).toBe(true);
    expect(await saldosCanje()).toEqual([]);
    expect(Number((await prisma.acopioCombustible.findUniqueOrThrow({ where: { id: a.id } })).litros)).toBe(0);
  });
});
