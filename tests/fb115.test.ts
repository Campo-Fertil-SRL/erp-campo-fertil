import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { clasificarAjustes, crearAjuste, anularAjuste } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-115: clasificar ajustes de a muchos", () => {
  it("clasifica los elegidos (no los anulados) y audita solo los que cambian", async () => {
    const ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    const aj = (imp?: string) => crearAjuste({ choferId: ch, fecha: d("2026-10-01"), tipo: "A_FAVOR", concepto: "x", importe: "1000", imputacion: imp }, actor);
    const [a, b, c, e] = [await aj(), await aj(), await aj("GASTO_VIAJE"), await aj()];
    await anularAjuste(e, "error", actor);
    await expect(clasificarAjustes([a], "OTRA", actor)).rejects.toThrow(/Elegí/);
    await expect(clasificarAjustes([], "LIQUIDACION", actor)).rejects.toThrow(/Tildá/);
    expect(await clasificarAjustes([a, b, c, e], "GASTO_VIAJE", actor)).toBe(2);
    const r = await prisma.ajusteChofer.findMany({ orderBy: { id: "asc" }, select: { id: true, imputacion: true } });
    expect(r.map((x) => x.imputacion)).toEqual(["GASTO_VIAJE", "GASTO_VIAJE", "GASTO_VIAJE", null]);
    expect(await prisma.auditoria.count({ where: { modulo: "cuenta_corriente_choferes", operacion: "EDITAR" } })).toBe(2);
  });
});
