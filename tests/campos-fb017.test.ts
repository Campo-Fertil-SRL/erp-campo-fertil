import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { separarCampoLote, esGanado, cicloActual, prepararImportacionCampos, confirmarImportacionCampos, exportarCamposLotes, COLUMNAS_EXPORTACION } from "@/lib/agro/importarCampos";
import { calcularComisionAgricola, calcularComisionesAgronomos } from "@/lib/agro/comisiones";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;
const HOY = new Date("2026-09-27T12:00:00Z");
// La planilla de la usuaria: columnas de cultivo y ganado sin título
const PLANILLA = [
  ["CAMPO/LOTE", "HECTAREA", "UBICACIO", "", "", "ING AGRONOM"],
  ["EL RINCON 1", "37", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 2", "50", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 3", "48", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 4", "29", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 5", "22", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 6", "55", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 7", "30", "LUCAS SUR", "TRIGO", "", "FACUNDO"],
  ["EL RINCON 8", "400", "LUCAS SUR", "", "GANADO", "FACUNDO"],
];

describe("importación de campos y lotes: interpretación", () => {
  it("separa campo y lote, reconoce ganado y el ciclo vigente", () => {
    expect(separarCampoLote("EL RINCON 8")).toEqual({ campo: "El Rincon", lote: "8" });
    expect(separarCampoLote("SAN MIGUEL 3")).toEqual({ campo: "San Miguel", lote: "3" });
    expect(separarCampoLote("La Esperanza - Lote 2B")).toEqual({ campo: "La Esperanza", lote: "2B" });
    expect(separarCampoLote("LA ESTANCIA")).toEqual({ campo: "La Estancia", lote: "Único" });
    expect([esGanado("GANADO"), esGanado("Hacienda de cría"), esGanado("TRIGO")]).toEqual([true, true, false]);
    expect([cicloActual(HOY), cicloActual(new Date("2027-03-01T12:00:00Z"))]).toEqual(["2026/2027", "2026/2027"]);
  });
});

describe("importación de campos y lotes (FB-017)", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("la planilla real: un campo con 8 lotes, 7 de trigo y 1 con ganado, y su agrónomo", async () => {
    const p = await prepararImportacionCampos(PLANILLA);
    expect(p.filas.every((f) => !f.errores.length)).toBe(true);
    expect(p.columnas.map((c) => c.uso)).toEqual(["Campo (o campo + lote)", "Hectáreas del lote", "Ubicación", "Cultivo / ganado", "Ganado", "Ingeniero agrónomo"]);
    expect(p.filas[7]).toMatchObject({ campo: "El Rincon", lote: "8", cultivo: null, haGanado: "400", agronomo: "Facundo" });
    const r = await confirmarImportacionCampos(p.filas, actor, HOY);
    if (!r.ok) throw new Error(r.errores.join());
    expect(r.r).toMatchObject({ campos: 1, lotes: 8, siembras: 7, ganado: 1, agronomos: 1, campanias: 1, cultivos: 0 });
    const campo = await prisma.campo.findFirstOrThrow({ include: { agronomo: true, lotes: { orderBy: { nombre: "asc" } } } });
    expect([campo.nombre, campo.ubicacion, campo.superficieTotal?.toString(), campo.agronomo?.nombre, campo.revisar]).toEqual(["El Rincon", "LUCAS SUR", "671", "Facundo", false]);
    const ganado = await prisma.usoGanadero.findFirstOrThrow({ include: { lote: true } });
    expect([ganado.lote.nombre, ganado.hectareas.toString(), ganado.desde.toISOString().slice(0, 10), ganado.hasta]).toEqual(["8", "400", "2026-09-27", null]);
    const siembras = await prisma.siembra.findMany({ include: { campania: true, lote: true } });
    expect(new Set(siembras.map((s) => s.campania.nombre))).toEqual(new Set(["Trigo 2026/2027"]));
    expect(siembras.find((s) => s.lote.nombre === "6")?.superficieSembrada.toString()).toBe("55");
    expect(siembras.every((s) => s.estado === "SEMBRADA")).toBe(true);
    expect((await prisma.agronomo.findFirstOrThrow()).revisar).toBe(true);
    // Volver a importar el mismo archivo no duplica nada
    const r2 = await confirmarImportacionCampos((await prepararImportacionCampos(PLANILLA)).filas, actor, HOY);
    expect(r2.ok && r2.r).toMatchObject({ campos: 0, lotes: 0, siembras: 0, ganado: 0, agronomos: 0 });
  });

  it("acepta datos incompletos (queda para completar) y un lote con cultivo y ganado", async () => {
    const p = await prepararImportacionCampos([
      ["Campo", "Lote", "Hectáreas", "Cultivo", "Ha ganado"],
      ["La Loma", "1", "", "Soja", ""],
      ["La Loma", "2", "100", "Maíz", "40"],
      ["Santa Rita", "", "120", "", ""],
    ]);
    expect(p.filas[0].avisos.join()).toMatch(/sin hectáreas/);
    const r = await confirmarImportacionCampos(p.filas, actor, HOY);
    if (!r.ok) throw new Error(r.errores.join());
    const loma = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Loma" }, include: { lotes: { include: { siembras: true } } } });
    expect([loma.superficieTotal, loma.revisar]).toEqual([null, true]);
    const [l1, l2] = [...loma.lotes].sort((a, b) => a.nombre.localeCompare(b.nombre));
    expect([l1.superficie, l1.revisar]).toEqual([null, true]);
    expect([l2.superficie?.toString(), (await prisma.usoGanadero.findFirstOrThrow({ where: { loteId: l2.id } })).hectareas.toString(), l2.siembras[0].superficieSembrada.toString()]).toEqual(["100", "40", "60"]);
    // Con columna "Lote" vacía la fila es solo del campo: sin lotes, con sus hectáreas como superficie
    const rita = await prisma.campo.findFirstOrThrow({ where: { nombre: "Santa Rita" }, include: { lotes: true } });
    expect([rita.lotes.length, rita.superficieTotal?.toString()]).toEqual([0, "120"]);
    // Al completar la ficha del lote desde su pantalla, se quita la marca
    const upd = await actualizar(def("lotes"), l1.id, { campoId: String(loma.id), nombre: "1", superficie: "80" }, actor);
    expect(upd.ok).toBe(true);
    expect((await prisma.lote.findUniqueOrThrow({ where: { id: l1.id } })).revisar).toBe(false);
  });

  it("con un error no guarda nada", async () => {
    const p = await prepararImportacionCampos([["Campo", "Hectáreas"], ["El Ombú 1", "50"], ["El Ombú 2", "cincuenta"]]);
    expect(p.filas[1].errores.join()).toMatch(/hectáreas inválidas/);
    const r = await confirmarImportacionCampos(p.filas, actor, HOY);
    expect(r.ok).toBe(false);
    expect(await prisma.campo.count()).toBe(0);
  });

  it("las hectáreas con ganado no se pueden sembrar", async () => {
    const campo = await prisma.campo.create({ data: { nombre: "Mixto", superficieTotal: "100" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "100" } });
    await prisma.usoGanadero.create({ data: { loteId: lote.id, hectareas: "40", desde: new Date("2026-01-01") } });
    const trigo = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Trigo" } });
    const camp = await prisma.campania.create({ data: { nombre: "Trigo 2026/2027", ciclo: "2026/2027", cultivoId: trigo.id } });
    const mal = await crear(def("siembras"), { loteId: String(lote.id), campaniaId: String(camp.id), cultivoId: String(trigo.id), superficieSembrada: "70", estado: "SEMBRADA" }, actor);
    expect(!mal.ok && mal.errores.superficieSembrada).toMatch(/Ganado 40 ha/);
    expect((await crear(def("siembras"), { loteId: String(lote.id), campaniaId: String(camp.id), cultivoId: String(trigo.id), superficieSembrada: "60", estado: "SEMBRADA" }, actor)).ok).toBe(true);
  });
});

describe("comisión del ingeniero agrónomo después de la cosecha", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("se calcula con la regla de su agrónomo, solo en sus campos y sin duplicar", async () => {
    const r = await confirmarImportacionCampos((await prepararImportacionCampos(PLANILLA)).filas, actor, HOY);
    if (!r.ok) throw new Error();
    const facundo = await prisma.agronomo.findFirstOrThrow();
    const otro = await prisma.agronomo.create({ data: { nombre: "Otra Ingeniera" } });
    const regla = await crear(def("reglas-comision-agricola"), { nombre: "Facundo trigo", agronomoId: String(facundo.id), base: "INGRESO", escalas: "0-3000: 1\n3000-: 2", vigenciaDesde: "2026-01-01" }, actor);
    if (!regla.ok) throw new Error(JSON.stringify(regla.errores));
    expect((await prisma.reglaComisionAgricola.findUniqueOrThrow({ where: { id: regla.id } })).beneficiario).toBe("Facundo");
    const sinBenef = await crear(def("reglas-comision-agricola"), { nombre: "x", base: "INGRESO", escalas: "0-: 1", vigenciaDesde: "2026-01-01" }, actor);
    expect(!sinBenef.ok && sinBenef.errores.beneficiario).toBeTruthy();
    const reglaOtro = await crear(def("reglas-comision-agricola"), { nombre: "Otra", agronomoId: String(otro.id), base: "INGRESO", escalas: "0-: 5", vigenciaDesde: "2026-01-01" }, actor);
    if (!reglaOtro.ok) throw new Error();

    const s1 = await prisma.siembra.findFirstOrThrow({ where: { lote: { nombre: "1" } } }); // 37 ha
    await crear(def("cosechas"), { siembraId: String(s1.id), fecha: "2026-12-10", toneladas: "129.5", precioTn: "200000" }, actor); // 3500 kg/ha → 2 %
    const res = await calcularComisionesAgronomos(actor);
    expect(res.calculadas).toHaveLength(1);
    expect(res.calculadas[0]).toMatchObject({ agronomo: "Facundo", importe: "518000" }); // 129,5 t × 200.000 × 2 %
    const com = await prisma.comisionAgricola.findFirstOrThrow();
    expect(com.agronomoId).toBe(facundo.id);
    expect((await calcularComisionesAgronomos(actor)).yaCalculadas).toBe(1);
    await expect(calcularComisionAgricola(s1.id, reglaOtro.id, actor)).rejects.toThrow(/no está a su cargo/);
  });
});

describe("exportar campos y lotes para completarlos y volver a importarlos (FB-020)", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("el archivo exportado se completa con lotes nuevos y se vuelve a importar sin duplicar", async () => {
    const r = await confirmarImportacionCampos((await prepararImportacionCampos(PLANILLA)).filas, actor, HOY);
    if (!r.ok) throw new Error();
    await prisma.campo.create({ data: { nombre: "Santa Rosa", ubicacion: "Villaguay" } }); // campo cargado a mano, sin lotes
    const filas = await exportarCamposLotes(HOY);
    expect(COLUMNAS_EXPORTACION).toContain("Lote");
    const col = (f: string[], t: string) => f[COLUMNAS_EXPORTACION.indexOf(t)];
    const sr = filas.find((f) => f[0] === "Santa Rosa")!;
    expect([col(sr, "Lote"), col(sr, "Ubicación"), col(sr, "Propio / arrendado")]).toEqual(["", "Villaguay", "Propio"]);
    const l8 = filas.find((f) => f[0] === "El Rincon" && f[1] === "8")!;
    expect([col(l8, "Ha lote"), col(l8, "Cultivo"), col(l8, "Ha ganado"), col(l8, "Ganado desde")]).toEqual(["400", "", "400", "27/09/2026"]);
    const l1 = filas.find((f) => f[0] === "El Rincon" && f[1] === "1")!;
    expect([col(l1, "Cultivo"), col(l1, "Ha cultivo"), col(l1, "Campaña")]).toEqual(["Trigo", "37", "2026/2027"]);
    // Volver a subirlo tal cual no cambia nada
    const tal = await prepararImportacionCampos([COLUMNAS_EXPORTACION, ...filas]);
    expect(tal.filas.filter((f) => f.errores.length)).toEqual([]);
    const r0 = await confirmarImportacionCampos(tal.filas, actor, HOY);
    expect(r0.ok && r0.r).toMatchObject({ campos: 0, lotes: 0, siembras: 0, ganado: 0 });
    // Completar: lotes para Santa Rosa y un lote nuevo en El Rincon
    const fila = (v: Record<string, string>) => COLUMNAS_EXPORTACION.map((t) => v[t] ?? "");
    const completado = [COLUMNAS_EXPORTACION, ...filas,
      fila({ Campo: "Santa Rosa", Lote: "1", "Ha lote": "80", Cultivo: "Soja", "Ing. agrónomo": "Facundo", "Propio / arrendado": "Arrendado", "Vencimiento contrato": "31/05/2028", Propietario: "Juan Pérez" }),
      fila({ Campo: "Santa Rosa", Lote: "2", "Ha lote": "60", "Ha ganado": "60" }),
      fila({ Campo: "El Rincon", Lote: "9", "Ha lote": "25", Cultivo: "Maíz" })];
    const p = await prepararImportacionCampos(completado);
    expect(p.filas.filter((f) => f.errores.length)).toEqual([]);
    const r2 = await confirmarImportacionCampos(p.filas, actor, HOY);
    if (!r2.ok) throw new Error(r2.errores.join());
    expect(r2.r).toMatchObject({ campos: 0, lotes: 3, siembras: 2, ganado: 1 });
    const santa = await prisma.campo.findFirstOrThrow({ where: { nombre: "Santa Rosa" }, include: { lotes: true, agronomo: true } });
    expect([santa.lotes.map((l) => l.nombre).sort(), santa.agronomo?.nombre, santa.superficieTotal?.toString()]).toEqual([["1", "2"], "Facundo", "140"]);
    // Propio / arrendado y contrato
    expect([santa.tenencia, santa.propietario, santa.vencimientoContrato?.toISOString().slice(0, 10)]).toEqual(["ALQUILADO", "Juan Pérez", "2028-05-31"]);
    expect((await prisma.campo.findFirstOrThrow({ where: { nombre: "El Rincon" } })).tenencia).toBe("PROPIO");
    // El Rincon tenía 671 ha = suma de sus lotes: con el lote 9 (25 ha) pasa a 696
    expect((await prisma.campo.findFirstOrThrow({ where: { nombre: "El Rincon" } })).superficieTotal?.toString()).toBe("696");
    expect(col(l8, "Ha campo")).toBe("671");
    const mal = await prepararImportacionCampos([["Campo", "Lote", "Propio / arrendado"], ["X", "1", "comodato"]]);
    expect(mal.filas[0].errores.join()).toMatch(/tenencia válida/);
  });
});

describe("reimportar no duplica cultivos cargados en una campaña general del ciclo", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("la siembra de soja en la campaña “2026/2027” (sin cultivo) se reconoce", async () => {
    const campo = await prisma.campo.create({ data: { nombre: "La Loma", superficieTotal: "100" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "100" } });
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const general = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    await prisma.siembra.create({ data: { nombre: "x", campaniaId: general.id, loteId: lote.id, cultivoId: soja.id, superficieSembrada: "100" } });
    const filas = await exportarCamposLotes(HOY);
    const r = await confirmarImportacionCampos((await prepararImportacionCampos([COLUMNAS_EXPORTACION, ...filas])).filas, actor, HOY);
    if (!r.ok) throw new Error(r.errores.join());
    expect(r.r).toMatchObject({ siembras: 0, campanias: 0 });
    expect(await prisma.siembra.count({ where: { cultivoId: soja.id } })).toBe(1);
  });
});

describe("hectáreas del campo repetidas en cada lote (FB-043)", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  const ARCHIVO = [
    ["Campo", "Lote", "Hectáreas", "Ubicación", "Propio / arrendado", "Cultivo", "Ha cultivo", "Campaña", "Ing. agrónomo"],
    ...[["1", "37"], ["2", "50"], ["3", "48"], ["4", "29"], ["5", "22"], ["6", "55"], ["7", "30"]].map(([l, ha]) => ["EL RINCON", l, "717", "VILLAGUAY", "ARRENDADO", "TRIGO", ha, "TRIGO 2026/2027", "FACUNDO"]),
  ];

  it("717 en los 7 lotes es la superficie del campo, no 7 × 717", async () => {
    const p = await prepararImportacionCampos(ARCHIVO);
    expect(p.filas[0].avisos.join()).toMatch(/superficie TOTAL del campo/);
    const r = await confirmarImportacionCampos(p.filas, actor, HOY);
    if (!r.ok) throw new Error(r.errores.join());
    const c = await prisma.campo.findFirstOrThrow({ where: { nombre: "El Rincon" }, include: { lotes: true, } });
    expect(c.superficieTotal?.toString()).toBe("717");
    expect(c.lotes.map((l) => l.superficie)).toEqual(Array(7).fill(null));
    expect(await prisma.siembra.aggregate({ _sum: { superficieSembrada: true } }).then((x) => x._sum.superficieSembrada?.toString())).toBe("271");
  });

  it("lotes de distinta superficie, o iguales que suman lo sembrado, se toman como del lote", async () => {
    const p = await prepararImportacionCampos([["Campo", "Lote", "Hectáreas", "Cultivo"], ["La Loma", "1", "100", "Soja"], ["La Loma", "2", "100", "Soja"], ["San Juan", "1", "80", "Maíz"], ["San Juan", "2", "60", "Maíz"]]);
    expect(p.filas.every((f) => !f.haRepetidas)).toBe(true);
  });

  it("columnas «Ha campo» y «Ha lote» explícitas", async () => {
    const p = await prepararImportacionCampos([["Campo", "Lote", "Ha campo", "Ha lote"], ["La Loma", "1", "300", "120"], ["La Loma", "2", "300", "150"]]);
    expect(p.columnas.map((c) => c.uso)).toEqual(["Campo (o campo + lote)", "Lote", "Hectáreas del campo", "Hectáreas del lote"]);
    const r = await confirmarImportacionCampos(p.filas, actor, HOY);
    if (!r.ok) throw new Error(r.errores.join());
    const c = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Loma" }, include: { lotes: { orderBy: { nombre: "asc" } } } });
    expect([c.superficieTotal?.toString(), c.lotes.map((l) => l.superficie?.toString())]).toEqual(["300", ["120", "150"]]);
  });

  it("corrige los campos ya importados con el error, solo los elegidos y una sola vez", async () => {
    const campo = await prisma.campo.create({ data: { nombre: "El Rincon", superficieTotal: "2151" } });
    const trigo = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Trigo" } });
    const camp = await prisma.campania.create({ data: { nombre: "Trigo 2026/2027", ciclo: "2026/2027" } });
    for (const [l, ha] of [["1", "37"], ["2", "50"], ["3", "48"]]) {
      const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: l, superficie: "717" } });
      await prisma.siembra.create({ data: { nombre: l, campaniaId: camp.id, loteId: lote.id, cultivoId: trigo.id, superficieSembrada: ha, estado: "SEMBRADA" } });
    }
    const otro = await prisma.campo.create({ data: { nombre: "Parejo", superficieTotal: "200" } });
    for (const l of ["1", "2"]) await prisma.lote.create({ data: { campoId: otro.id, nombre: l, superficie: "100" } }); // legítimo: 2 × 100 = 200, sin uso
    const { camposConSuperficieRepetida, corregirSuperficieRepetida } = await import("@/lib/agro/superficies");
    const lista = await camposConSuperficieRepetida();
    expect(lista.map((c) => [c.nombre, c.haPorLote, c.seguro])).toEqual([["El Rincon", 717, true]]);
    expect(await corregirSuperficieRepetida([campo.id, otro.id], actor)).toBe(1);
    const c = await prisma.campo.findUniqueOrThrow({ where: { id: campo.id }, include: { lotes: true } });
    expect([c.superficieTotal?.toString(), c.lotes.every((l) => l.superficie === null && l.revisar)]).toEqual(["717", true]);
    expect(await prisma.siembra.count({ where: { lote: { campoId: campo.id } } })).toBe(3);
    expect(await corregirSuperficieRepetida([campo.id], actor)).toBe(0); // idempotente
    expect((await prisma.lote.findMany({ where: { campoId: otro.id } })).map((l) => l.superficie?.toString())).toEqual(["100", "100"]);
  });
});
