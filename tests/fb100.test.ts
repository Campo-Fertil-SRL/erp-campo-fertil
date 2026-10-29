import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje } from "@/lib/viajes/servicio";
import { aprenderDistancia, distanciaEntre, guardarDistancia } from "@/lib/viajes/distancias";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "ACA" } })).id;
  ctx.a = (await prisma.lugar.create({ data: { nombre: "Campo Norte" } })).id;
  ctx.b = (await prisma.lugar.create({ data: { nombre: "Puerto Rosario" } })).id;
  ctx.s = (await prisma.lugar.create({ data: { nombre: "Origen sin especificar" } })).id;
});
const viaje = (o: number, d: number, extra: Record<string, string> = {}) => guardarViaje({ fecha: "2026-10-10", clienteId: String(ctx.cli), origenId: String(o), destinoId: String(d), toneladas: "30", ...extra }, null, actor);

describe("FB-100: km por recorrido", () => {
  it("se aprenden del primer viaje con km, sirven para la vuelta y no se pisan", async () => {
    expect(await distanciaEntre(ctx.a, ctx.b)).toBeNull();
    const r1 = await viaje(ctx.a, ctx.b, { kmCargados: "320" });
    expect(r1.ok).toBe(true);
    const v1 = await prisma.viaje.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } });
    expect([v1.kmCargados, v1.kmReales]).toEqual([320, null]); // FB-109: los km reales se cargan aparte
    // La vuelta (destino → origen) usa la misma distancia
    expect(await distanciaEntre(ctx.b, ctx.a)).toBe(320);
    // Otro viaje con otros km no cambia la guardada
    await viaje(ctx.b, ctx.a, { kmCargados: "330" });
    expect(await distanciaEntre(ctx.a, ctx.b)).toBe(320);
    // Lugares «sin especificar»: no se aprende
    expect(await aprenderDistancia(prisma, ctx.s, ctx.b, 100)).toBe(false);
    // A mano: reemplaza
    await guardarDistancia(ctx.b, ctx.a, 315, actor);
    expect(await distanciaEntre(ctx.a, ctx.b)).toBe(315);
    await expect(guardarDistancia(ctx.a, ctx.a, 10, actor)).rejects.toThrow(/distinto/);
  });

  it("editar un viaje sin mandar los km no los borra; km inválidos se rechazan", async () => {
    const r = await viaje(ctx.a, ctx.b, { kmCargados: "320" });
    const id = (r as { id: number }).id;
    await guardarViaje({ fecha: "2026-10-10", clienteId: String(ctx.cli), origenId: String(ctx.a), destinoId: String(ctx.b), toneladas: "31" }, id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id } })).kmCargados).toBe(320);
    expect(await viaje(ctx.a, ctx.b, { kmCargados: "3,5" })).toMatchObject({ ok: false, errores: { kmCargados: expect.any(String) } });
    expect(await viaje(ctx.a, ctx.b, { kmCargados: "9000" })).toMatchObject({ ok: false, errores: { kmCargados: expect.stringMatching(/máximo/) } });
  });
});
