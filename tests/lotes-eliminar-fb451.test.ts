// FB-451: un lote sin nada cargado se puede eliminar; si tiene algo, solo desactivar.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { eliminarLote, usoDeLote } from "@/lib/agro/lotesCampos";
import { adminId, limpiar } from "./helpers";

let u = 0;
beforeEach(async () => { await limpiar(); u = await adminId(); });

describe("FB-451: eliminar lotes", () => {
  it("elimina el lote vacío y no deja eliminar uno con algo cargado", async () => {
    const campo = await prisma.campo.create({ data: { nombre: "Neumann" } });
    const libre = await prisma.lote.create({ data: { campoId: campo.id, nombre: "9" } });
    const usado = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "50" } });
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } });
    const camp = await prisma.campania.create({ data: { nombre: "Colza 2026/2027", ciclo: "2026/2027", cultivoId: colza.id } });
    await prisma.siembra.create({ data: { nombre: "s1", campaniaId: camp.id, loteId: usado.id, cultivoId: colza.id, superficieSembrada: "50" } });
    expect(await usoDeLote(libre.id)).toEqual({ usos: [], libre: true });
    expect(await usoDeLote(usado.id)).toEqual({ usos: ["1 siembra(s)"], libre: false });
    expect(await eliminarLote(usado.id, u)).toMatchObject({ ok: false, error: /siembra.*desactivar/ });
    expect(await eliminarLote(libre.id, u)).toEqual({ ok: true, campoId: campo.id });
    expect(await prisma.lote.findMany({ select: { nombre: true } })).toEqual([{ nombre: "1" }]);
    expect(await prisma.auditoria.count({ where: { modulo: "lotes", operacion: "ELIMINAR" } })).toBe(1);
  });
});
