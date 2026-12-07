import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { borrarCargasImportadas, crearCarga, resumenCargasImportadas } from "@/lib/flota/combustible";
import { adminId, limpiar } from "./helpers";

describe("FB-335: borrar las cargas de combustible importadas", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("borra solo las importadas (del período), con confirmación de la cantidad; quedan en la auditoría", async () => {
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const eq = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } });
    const imp = (fecha: string) => prisma.cargaCombustible.create({ data: { fecha: new Date(`${fecha}T00:00:00Z`), equipoId: eq.id, litros: "100", precioLitro: "1000", importe: "100000", tanqueLleno: false, observaciones: "Importado de planilla", usuarioId: actor } });
    await imp("2026-10-01"); await imp("2026-11-01"); await imp("2026-11-15");
    const manual = await crearCarga({ fecha: "2026-11-02", equipoId: String(eq.id), litros: "50", precioLitro: "1000" }, actor);
    if (!manual.ok) throw new Error("manual");
    const nov = { desde: new Date("2026-11-01T00:00:00Z"), hasta: new Date("2026-11-30T00:00:00Z") };
    expect(await resumenCargasImportadas(nov)).toMatchObject({ cantidad: 2, litros: 200, importe: 200000 });
    expect(await borrarCargasImportadas(nov, 3, actor)).toMatchObject({ ok: false, error: /ahora son 2/ });
    expect(await borrarCargasImportadas(nov, 2, actor)).toEqual({ ok: true, borradas: 2 });
    expect(await prisma.cargaCombustible.count()).toBe(2); // la de octubre y la manual
    const a = await prisma.auditoria.findFirstOrThrow({ where: { modulo: "combustible", operacion: "ELIMINAR" } });
    expect(JSON.stringify(a.antes)).toMatch(/"cantidad":2/);
    expect(await borrarCargasImportadas({}, 1, actor)).toEqual({ ok: true, borradas: 1 });
    expect(await prisma.cargaCombustible.findMany({ select: { id: true } })).toEqual([{ id: manual.id }]);
  });
});
