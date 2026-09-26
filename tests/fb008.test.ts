import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;
let actor = 0;

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
});

describe("campañas por producto y varios cultivos por lote", () => {
  it("la campaña por producto se nombra sola y valida el ciclo", async () => {
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const r = await crear(def("campanias"), { cultivoId: String(soja.id), ciclo: "2026/2027", nombre: "", estado: "PLANIFICADA" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.campania.findUniqueOrThrow({ where: { id: r.id } })).nombre).toBe("Soja 2026/2027");
    const mal = await crear(def("campanias"), { cultivoId: "", ciclo: "2026/2028", nombre: "", estado: "PLANIFICADA" }, actor);
    expect(mal.ok).toBe(false);
    const dup = await crear(def("campanias"), { cultivoId: String(soja.id), ciclo: "2026/2027", nombre: "", estado: "PLANIFICADA" }, actor);
    expect(dup.ok).toBe(false);
  });

  it("un lote de 100 ha admite 50 de maíz + 50 de soja en el ciclo, pero no más", async () => {
    const [soja, maiz, trigo] = await Promise.all(["Soja", "Maíz", "Trigo"].map((n) => prisma.cultivo.findUniqueOrThrow({ where: { nombre: n } })));
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "100" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "L1", superficie: "100" } });
    const cSoja = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const cMaiz = await prisma.campania.create({ data: { nombre: "Maíz 2026/2027", ciclo: "2026/2027", cultivoId: maiz.id } });
    const siembra = (campaniaId: number, cultivoId: number, ha: string) =>
      crear(def("siembras"), { campaniaId: String(campaniaId), loteId: String(lote.id), cultivoId: String(cultivoId), superficieSembrada: ha, estado: "SEMBRADA" }, actor);
    expect((await siembra(cMaiz.id, maiz.id, "50")).ok).toBe(true);
    const s2 = await siembra(cSoja.id, soja.id, "50");
    expect(s2.ok).toBe(true);
    const exceso = await siembra(cSoja.id, soja.id, "10");
    expect(exceso.ok).toBe(false);
    if (!exceso.ok) expect(exceso.errores.superficieSembrada).toMatch(/quedan 0 ha libres/);
    // cultivo distinto al de la campaña por producto
    const otro = await siembra(cSoja.id, trigo.id, "1");
    expect(otro.ok).toBe(false);
    if (!otro.ok) expect(otro.errores.cultivoId).toMatch(/otro cultivo/);
    // editar la soja a 60 ha: excede (50 de maíz + 60)
    if (!s2.ok) throw new Error();
    const ed = await actualizar(def("siembras"), s2.id, { campaniaId: String(cSoja.id), loteId: String(lote.id), cultivoId: String(soja.id), superficieSembrada: "60", estado: "SEMBRADA" }, actor);
    expect(ed.ok).toBe(false);
  });
});

describe("equipos (tractor + acoplado) y choferes", () => {
  it("un tractor o acoplado pertenece a un solo equipo activo", async () => {
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tc = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const ta = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Semirremolque tolva" } });
    const c1 = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tc.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } });
    const a1 = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: ta.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } });
    const u1 = await crear(def("unidades"), { nombre: "Equipo 1", camionId: String(c1.id), acopladoId: String(a1.id) }, actor);
    expect(u1.ok).toBe(true);
    const u2 = await crear(def("unidades"), { nombre: "Equipo 2", camionId: String(c1.id), acopladoId: String(a1.id) }, actor);
    expect(u2.ok).toBe(false);
    if (!u2.ok) expect([u2.errores.camionId, u2.errores.acopladoId]).toEqual(['Ya forma parte del equipo "Equipo 1"', 'Ya forma parte del equipo "Equipo 1"']);
    // un acoplado no puede ir como tractor
    const u3 = await crear(def("unidades"), { nombre: "Equipo 3", camionId: String(a1.id) }, actor);
    expect(u3.ok).toBe(false);
  });

  it("sueldo fijo exige el importe", async () => {
    const r = await crear(def("choferes"), { apellido: "Pérez", nombre: "Juan", dni: "30111222", estado: "ACTIVO", modalidadLiquidacion: "SUELDO_FIJO_COMISION", sueldoFijo: "" }, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.sueldoFijo).toBeTruthy();
    const ok = await crear(def("choferes"), { apellido: "Pérez", nombre: "Juan", dni: "30111222", estado: "ACTIVO", modalidadLiquidacion: "SUELDO_FIJO_COMISION", sueldoFijo: "650.000" }, actor);
    expect(ok.ok).toBe(true);
  });
});

describe("orígenes y destinos precargados", () => {
  it("lista sin nombres repetidos, con provincia válida y los nodos principales", async () => {
    const { LUGARES_ARGENTINA } = await import("@/lib/lugares-argentina");
    const { PROVINCIAS } = await import("@/lib/entidades/catalogo");
    const nombres = LUGARES_ARGENTINA.map((l) => l[0]);
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(LUGARES_ARGENTINA.every(([, , p]) => PROVINCIAS.some((x) => x.valor === p))).toBe(true);
    for (const n of ["Villaguay", "Rosario (puerto)", "Puerto Quequén", "Bahía Blanca (puerto Ing. White)", "Timbúes (puerto)"]) expect(nombres).toContain(n);
  });
});
