import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { crear } from "@/lib/entidades/servicio";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { confirmarImportacion } from "@/lib/importacion";
import { opcionesCarga } from "@/lib/flota/consultas";
import { adminId, limpiar } from "./helpers";

describe("FB-321: movilidades", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  const def = obtenerEntidad("movilidades")!;

  it("alta con dominio, descripción, responsable y año; interno, tipo y estado solos; dominio sin repetir", async () => {
    const r = await crear(def, { patente: "ab 123 cd", descripcion: "Toyota Hilux blanca", responsable: "Juan Pérez", anio: "2021" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const m = await prisma.equipo.findUniqueOrThrow({ where: { id: r.id }, include: { tipo: true, estado: true } });
    expect([m.categoria, m.patente, m.interno, m.descripcion, m.responsable, m.anio, m.tipo.categoria, m.estado.nombre]).toEqual(["MOVILIDAD", "AB123CD", "AB123CD", "Toyota Hilux blanca", "Juan Pérez", 2021, "MOVILIDAD", "Disponible"]);
    expect(await crear(def, { patente: "AB123CD" }, actor)).toMatchObject({ ok: false, errores: { patente: expect.stringMatching(/dominio/) } });
    // Carga combustible como cualquier equipo
    expect((await opcionesCarga()).equipos.some((e) => e.valor === String(r.id))).toBe(true);
  });

  it("importación: dominio, descripción, responsable y año", async () => {
    const res = await confirmarImportacion(def, [
      { n: 2, valores: { patente: "AA111BB", descripcion: "Ford Ranger", responsable: "Ana", anio: "2019" } },
      { n: 3, valores: { patente: "AC222DD", descripcion: "Fiat Strada", responsable: "Luis", anio: "2023" } },
    ], actor);
    expect(res).toMatchObject({ creados: 2, errores: [] });
    expect(await prisma.equipo.count({ where: { categoria: "MOVILIDAD" } })).toBe(2);
    // Volver a subir el mismo archivo no duplica
    const otra = await confirmarImportacion(def, [{ n: 2, valores: { patente: "AA111BB", descripcion: "Ford Ranger", responsable: "Ana", anio: "2019" } }], actor);
    expect(otra.creados).toBe(0);
  });
});
