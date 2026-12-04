import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cerealesPorCampo } from "@/lib/viajes/ordenCarga";
import { limpiar } from "./helpers";

describe("FB-317: campos con el cereal cultivado (orden de carga)", () => {
  beforeEach(async () => { await limpiar(); });

  it("solo siembras sembradas o en cosecha de campañas abiertas; vincula por producto o por nombre", async () => {
    const abierta = await prisma.campania.create({ data: { nombre: "2026/2027", estado: "EN_CURSO" } });
    const cerrada = await prisma.campania.create({ data: { nombre: "2024/2025", estado: "CERRADA" } });
    const [a, b, c] = [await prisma.campo.create({ data: { nombre: "A" } }), await prisma.campo.create({ data: { nombre: "B" } }), await prisma.campo.create({ data: { nombre: "C" } })];
    const lote = async (campoId: number) => prisma.lote.create({ data: { campoId, nombre: `L${campoId}`, superficie: "100" } });
    const [la, lb, lc] = [await lote(a.id), await lote(b.id), await lote(c.id)];
    // Cultivos propios de la prueba (no se tocan los del sistema): uno vinculado por producto y otro por nombre
    const pA = await prisma.productoCarga.upsert({ where: { nombre: "Cereal FB317 A" }, update: {}, create: { nombre: "Cereal FB317 A" } });
    const pB = await prisma.productoCarga.upsert({ where: { nombre: "Cereal FB317 Ñandú" }, update: {}, create: { nombre: "Cereal FB317 Ñandú" } });
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Cultivo FB317 A" }, update: { productoCargaId: pA.id }, create: { nombre: "Cultivo FB317 A", productoCargaId: pA.id } });
    const maiz = await prisma.cultivo.upsert({ where: { nombre: "cereal fb317 ñandu" }, update: { productoCargaId: null }, create: { nombre: "cereal fb317 ñandu" } });
    const [pSoja, pMaiz] = [pA, pB];
    let k = 0;
    const s = (loteId: number, cultivoId: number, estado: string, campaniaId = abierta.id) => prisma.siembra.create({ data: { nombre: `S${++k}`, campaniaId, loteId, cultivoId, estado, superficieSembrada: "100" } as never });
    await s(la.id, soja.id, "SEMBRADA");
    await s(la.id, maiz.id, "COSECHADA");
    await s(lb.id, soja.id, "PLANIFICADA");
    await s(lc.id, soja.id, "SEMBRADA", cerrada.id);
    const r = await cerealesPorCampo();
    expect(r[String(a.id)]?.sort()).toEqual([String(pSoja.id), String(pMaiz.id)].sort());
    expect(r[String(b.id)]).toBeUndefined();
    expect(r[String(c.id)]).toBeUndefined();
  });
});
