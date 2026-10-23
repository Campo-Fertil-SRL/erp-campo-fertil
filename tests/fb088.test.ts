import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { permisosInicialesDeRol } from "@/lib/permisos-catalogo";
import { confirmarImportacionKm, guardarKmMensual, mesDePlanilla, prepararImportacionKm } from "@/lib/flota/kmMensual";
import { resultadoCamiones } from "@/lib/costos/resultadoCamiones";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });
const camion = async (interno: string, patente: string) => {
  const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
  return prisma.equipo.create({ data: { interno, patente, tipoId: tipo.id, categoria: "CAMION", estadoId: est.id } as never });
};

describe("FB-088: km por camión y mes", () => {
  it("solo los roles administradores tienen el permiso", () => {
    for (const r of ["ADMINISTRADOR", "ADMINISTRACION"]) expect(permisosInicialesDeRol(r)).toContain("km_equipos.editar");
    for (const r of ["LOGISTICA", "MANTENIMIENTO", "CAMPO", "CHOFER"]) expect(permisosInicialesDeRol(r).some((p) => p.startsWith("km_equipos."))).toBe(false);
  });

  it("interpreta los meses de la planilla", () => {
    expect(["09/2026", "9/26", "2026-09", "2026-09-01", "15/09/2026", "sep-26", "Septiembre 2026", "setiembre 2026"].map(mesDePlanilla)).toEqual(Array(8).fill("2026-09"));
    expect(["13/2026", "hola", ""].map(mesDePlanilla)).toEqual([null, null, null]);
  });

  it("importa, reemplaza, se carga a mano y lo usa el resultado de camiones", async () => {
    const c1 = await camion("12", "AA123BB");
    const c2 = await camion("15", "AC555ZZ");
    await prisma.unidad.create({ data: { nombre: "Equipo 15", camionId: c2.id } });
    const p = await prepararImportacionKm([
      ["Mes", "Camión", "Km", "Observaciones"],
      ["09/2026", "AA123BB", "12.450", ""],
      ["09/2026", "Equipo 15", "9870", "taller"],
      ["09/2026", "12", "100", ""], // repetido
      ["09/2026", "ZZ", "100", ""],
      ["01/2099", "12", "100", ""],
      ["borrar esta fila (ejemplo)", "12", "1", ""],
    ]);
    expect(p.filas.map((f) => f.errores.length > 0)).toEqual([false, false, true, true, true]);
    expect(p.filas[1].avisos.join()).toMatch(/tractor/);
    const ok = await confirmarImportacionKm(p.filas.filter((f) => !f.errores.length), actor);
    expect(ok).toMatchObject({ ok: true, r: { nuevos: 2, reemplazados: 0, km: 22320 } });
    // Reimportar el mismo mes reemplaza (con aviso)
    const p2 = await prepararImportacionKm([["Mes", "Camión", "Km"], ["09/2026", "12", "13000"]]);
    expect(p2.filas[0].avisos.join()).toMatch(/reemplaza/);
    expect(await confirmarImportacionKm(p2.filas, actor)).toMatchObject({ ok: true, r: { nuevos: 0, reemplazados: 1 } });
    // A mano: carga, y km vacío quita
    await guardarKmMensual({ equipoId: c1.id, mes: "2026-08", km: "5000" }, actor);
    await expect(guardarKmMensual({ equipoId: c1.id, mes: "2026-08", km: "50.5" }, actor)).rejects.toThrow(/entero/);
    expect((await guardarKmMensual({ equipoId: c1.id, mes: "2026-08", km: null }, actor)).quitado).toBe(true);
    expect(await prisma.kmMensualEquipo.count()).toBe(2);
    expect(await prisma.auditoria.count({ where: { modulo: "km_equipos" } })).toBe(5);
    // El resultado de camiones usa los km informados
    await prisma.cargaCombustible.create({ data: { fecha: new Date("2026-09-10T00:00:00Z"), equipoId: c1.id, litros: "3900", precioLitro: "1000", importe: "3900000" } });
    const r = await resultadoCamiones("2026-09", "2026-09", c1.id);
    expect([r.meses[0].km, r.meses[0].litrosKm?.toString()]).toEqual([13000, "0.3"]);
  });
});

describe("FB-089: informe diario del GPS", () => {
  it("suma los km de cada día por camión y mes", async () => {
    await camion("12", "AF500KD");
    const enc = ["Orden", "Entidad", "Alias", "Etiquetas", "Tipo", "Fecha GPS", "Distancia recorrida (km)", "Tiempo en contacto (seg)"];
    const fila = (o: number, ent: string, f: string, km: string) => [String(o), ent, "Rojas ", " ", "Auto ", `${f} `, km, "100"];
    const p = await prepararImportacionKm([enc,
      fila(1, "AF500KD", "26-08-2026", "595.8"), fila(2, "AF500KD", "08-08-2026", "254.7"), fila(3, "AF500KD", "09-08-2026", "0"),
      fila(4, "AF500KD", "01-09-2026", "100.4"),
      fila(5, "ZZ999ZZ", "01-09-2026", "50"), fila(6, "ZZ999ZZ", "02-09-2026", "50"),
    ]);
    expect(p.columnas.filter((c) => c.uso !== "no se usa").map((c) => c.uso)).toEqual(["Camión", "Mes", "Km"]);
    expect(p.filas.map((f) => [f.n, f.hasta, f.mes, f.km, f.dias, f.errores.length])).toEqual([
      [2, 4, "2026-08", "851", 3, 0], [5, 5, "2026-09", "100", 1, 0], [6, 7, "2026-09", "100", 2, 1],
    ]);
    expect(p.filas[0].avisos.join()).toMatch(/3 día/);
    // Día repetido (el GPS lo hace al cambiar de mes): fila idéntica (salvo el orden) no se suma; distinta, se suma
    const r = await prepararImportacionKm([enc, fila(1, "AF500KD", "01-08-2026", "10"), fila(2, "AF500KD", "01-08-2026", "10"), fila(3, "AF500KD", "02-08-2026", "5"), fila(4, "AF500KD", "02-08-2026", "8")]);
    expect([r.filas.length, r.filas[0].km, r.filas[0].dias, r.filas[0].errores]).toEqual([1, "23", 2, []]);
    expect(r.filas[0].avisos.join(" | ")).toMatch(/fila 3 \(01\/08\/2026\) idéntica a otra: no se sumó.*fila 5: el 02\/08\/2026 aparece otra vez con datos distintos: se sumaron las dos/);
    expect(await confirmarImportacionKm(p.filas.filter((f) => !f.errores.length), actor)).toMatchObject({ ok: true, r: { nuevos: 2, km: 951 } });
  });
});
