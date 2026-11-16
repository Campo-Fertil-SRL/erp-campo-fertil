import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { mapaNombresLugares, unificarLugares } from "@/lib/lugares/unificar";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-207: unificar orígenes y destinos repetidos", () => {
  it("pasa viajes, tarifas y distancias al que queda; los repetidos quedan de alias", async () => {
    const cli = await prisma.cliente.create({ data: { razonSocial: "Cliente" } });
    const [base, quequen, pto, otro] = await Promise.all(["Base", "Puerto Quequén", "Pto. Quequen", "Rosario"].map((nombre, i) => prisma.lugar.create({ data: { nombre, ...(i === 2 ? { localidad: "Necochea", kmDesdeBase: 300 } : {}) } })));
    const viaje = (o: number, d: number) => prisma.viaje.create({ data: { fecha: new Date("2026-10-01"), clienteId: cli.id, origenId: o, destinoId: d } });
    const v1 = await viaje(base.id, pto.id);
    const v2 = await viaje(pto.id, otro.id);
    await prisma.tarifa.create({ data: { nombre: "T", clienteId: cli.id, origenId: base.id, destinoId: pto.id, modalidad: "POR_TONELADA", valor: "1000", vigenciaDesde: new Date("2026-01-01") } });
    // Distancias: Base–Pto (viaje) choca con Base–Quequén (manual); Pto–Rosario se mueve; Quequén–Pto queda de un lugar a sí mismo
    const par = (a: number, b: number) => (a < b ? { lugarAId: a, lugarBId: b } : { lugarAId: b, lugarBId: a });
    await prisma.distancia.createMany({ data: [
      { ...par(base.id, quequen.id), km: 310, fuente: "MANUAL" }, { ...par(base.id, pto.id), km: 305 },
      { ...par(pto.id, otro.id), km: 500 }, { ...par(quequen.id, pto.id), km: 2 },
    ] });

    const r = await unificarLugares(quequen.id, [pto.id], actor);
    expect(r).toMatchObject({ ok: true, r: { viajes: 2, tarifas: 1 } });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v1.id } })).destinoId).toBe(quequen.id);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v2.id } })).origenId).toBe(quequen.id);
    expect((await prisma.tarifa.findFirstOrThrow()).destinoId).toBe(quequen.id);
    const dist = await prisma.distancia.findMany({ orderBy: { km: "asc" } });
    expect(dist.map((d) => [d.km, d.fuente])).toEqual([[310, "MANUAL"], [500, "VIAJE"]]);
    const q = await prisma.lugar.findUniqueOrThrow({ where: { id: quequen.id } });
    expect([q.localidad, q.kmDesdeBase]).toEqual(["Necochea", 300]);
    const p = await prisma.lugar.findUniqueOrThrow({ where: { id: pto.id } });
    expect([p.activo, p.unificadoEnId]).toEqual([false, quequen.id]);
    expect((await mapaNombresLugares()).buscar("PTO QUEQUÉN")?.id).toBe(quequen.id);
    expect(await unificarLugares(pto.id, [otro.id], actor)).toMatchObject({ ok: false });
  });
});
