import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { mapaNombresClientes, unificarClientes } from "@/lib/clientes/unificar";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  ctx.w = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
  ctx.wr = (await prisma.cliente.create({ data: { razonSocial: "Wagner Ruben", cuit: "20111222333" } })).id;
  ctx.l = (await prisma.lugar.create({ data: { nombre: "A" } })).id;
  ctx.l2 = (await prisma.lugar.create({ data: { nombre: "B" } })).id;
  for (const c of [ctx.w, ctx.wr, ctx.wr]) await prisma.viaje.create({ data: { fecha: new Date("2026-10-01T00:00:00Z"), clienteId: c, origenId: ctx.l, destinoId: ctx.l2 } });
});

describe("FB-159: unificar clientes", () => {
  it("pasa los viajes al que queda, da de baja el repetido y recuerda su nombre", async () => {
    const r = await unificarClientes(ctx.w, [ctx.wr], actor);
    expect(r.ok && r.r.viajes).toBe(2);
    expect(await prisma.viaje.count({ where: { clienteId: ctx.w } })).toBe(3);
    const wr = await prisma.cliente.findUniqueOrThrow({ where: { id: ctx.wr } });
    expect([wr.activo, wr.unificadoEnId, wr.cuit]).toEqual([false, ctx.w, null]);
    expect((await prisma.cliente.findUniqueOrThrow({ where: { id: ctx.w } })).cuit).toBe("20111222333"); // el que queda no tenía CUIT
    const m = await mapaNombresClientes();
    expect(m.buscar("wagner  ruben")).toEqual({ id: ctx.w, razonSocial: "Wagner", alias: true });
    expect(m.buscar("Wagner")).toEqual({ id: ctx.w, razonSocial: "Wagner", alias: false });
  });
  it("no se unifica la propia empresa con un cliente de afuera, ni en uno ya unificado", async () => {
    const cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
    expect(await unificarClientes(ctx.w, [cf], actor)).toMatchObject({ ok: false });
    await unificarClientes(ctx.w, [ctx.wr], actor);
    expect(await unificarClientes(ctx.wr, [ctx.w], actor)).toMatchObject({ ok: false });
  });
});
