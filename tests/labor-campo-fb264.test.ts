// FB-264: la labor se carga por campo (obligatorio); el lote es opcional.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { crearLabor } from "@/lib/agro/labores";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });

describe("FB-264: labor por campo, lote opcional", () => {
  it("campo obligatorio; sin lote queda del campo; con cultivo toma su lote; el lote tiene que ser del campo", async () => {
    const u = await adminId();
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } }), b = await prisma.campo.create({ data: { nombre: "B" } });
    const la = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "50" } });
    const lb = await prisma.lote.create({ data: { campoId: b.id, nombre: "1", superficie: "40" } });
    const s = await prisma.siembra.create({ data: { nombre: "s", campaniaId: camp.id, loteId: la.id, cultivoId: soja.id, superficieSembrada: "50" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Labranza" }, create: { nombre: "Labranza" }, update: {} });
    const base = { fecha: "2026-10-01", campaniaId: String(camp.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };

    expect(await crearLabor(base, u)).toMatchObject({ ok: false, errores: { campoId: "Obligatorio" } });
    const r1 = await crearLabor({ ...base, campoId: String(a.id) }, u);
    expect(r1.ok).toBe(true);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } })).toMatchObject({ campoId: a.id, loteId: null, siembraId: null });
    // Con el cultivo y sin lote: queda en el lote de esa siembra
    const r2 = await crearLabor({ ...base, campoId: String(a.id), siembraId: String(s.id) }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r2 as { id: number }).id } })).toMatchObject({ campoId: a.id, loteId: la.id, siembraId: s.id });
    // Lote de otro campo o siembra de otro campo: no
    expect(await crearLabor({ ...base, campoId: String(a.id), loteId: String(lb.id) }, u)).toMatchObject({ ok: false, errores: { _: "El lote no es de ese campo" } });
    expect((await crearLabor({ ...base, campoId: String(b.id), siembraId: String(s.id) }, u)).ok).toBe(false);
    // Solo con lote (como antes): el campo sale del lote
    const r3 = await crearLabor({ ...base, loteId: String(lb.id) }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r3 as { id: number }).id } })).toMatchObject({ campoId: b.id, loteId: lb.id });
  });
});
