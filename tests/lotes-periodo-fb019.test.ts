import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { cambiarFechasSiembra, limitesCiclo, intervaloSiembra, picoOcupacion, registrarUsoGanadero, terminarUsoGanadero, intervalosLote, ocupacionEn } from "@/lib/agro/ocupacion";
import { obtenerAlertas } from "@/lib/alertas";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const def = (s: string) => obtenerEntidad(s)!;

describe("uso del lote por período: cálculo", () => {
  it("límites del ciclo y período de cada siembra", () => {
    expect(limitesCiclo("Trigo 2026/2027")).toEqual({ ini: d("2026-06-01"), fin: d("2027-06-01") });
    const camp = { ciclo: "2026/2027", nombre: "Trigo 2026/2027", fechaInicio: null, fechaFin: null };
    const base = { superficieSembrada: "400", fechaSiembra: null, fechaFin: null, estado: "SEMBRADA", campania: camp, cosechas: [] };
    expect(intervaloSiembra(base)).toEqual({ ini: d("2026-06-01"), fin: d("2027-06-01"), sinFecha: true }); // sin fechas: todo el ciclo
    expect(intervaloSiembra({ ...base, fechaSiembra: d("2026-06-20"), fechaFin: d("2026-12-15") })).toEqual({ ini: d("2026-06-20"), fin: d("2026-12-15"), sinFecha: false });
    // Cosechada: libera el lote en la última cosecha
    expect(intervaloSiembra({ ...base, estado: "COSECHADA", cosechas: [{ fecha: d("2026-12-01") }, { fecha: d("2026-12-10") }] }).fin).toEqual(d("2026-12-10"));
  });
  it("pico de ocupación en el tiempo (lo que termina un día deja libre ese día)", () => {
    const ganado = { ha: 400, ini: d("2026-09-27"), fin: d("2027-01-15"), etiqueta: "Ganado" };
    const soja = { ha: 400, ini: d("2027-01-15"), fin: d("2027-05-01"), etiqueta: "Soja" };
    expect(picoOcupacion([ganado, soja]).ha).toBe(400);
    expect(picoOcupacion([ganado, { ...soja, ini: d("2027-01-10") }]).ha).toBe(800);
    expect(ocupacionEn([ganado, soja], 400, d("2026-10-01"))).toEqual({ cultivos: 0, ganado: 400, libres: 0 });
    expect(ocupacionEn([ganado, soja], 400, d("2027-02-01"))).toEqual({ cultivos: 400, ganado: 0, libres: 0 });
  });
});

describe("uso del lote por período (FB-019)", () => {
  let actor = 0;
  const c = {} as Record<string, number>;
  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const campo = await prisma.campo.create({ data: { nombre: "El Rincon", superficieTotal: "400" } });
    c.lote = (await prisma.lote.create({ data: { campoId: campo.id, nombre: "8", superficie: "400" } })).id;
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const trigo = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Trigo" } });
    c.soja = soja.id; c.trigo = trigo.id;
    c.campSoja = (await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } })).id;
    c.campTrigo = (await prisma.campania.create({ data: { nombre: "Trigo 2026/2027", ciclo: "2026/2027", cultivoId: trigo.id } })).id;
  });
  const sembrar = (o: Record<string, string>) => crear(def("siembras"), { loteId: String(c.lote), campaniaId: String(c.campSoja), cultivoId: String(c.soja), superficieSembrada: "400", estado: "PLANIFICADA", ...o }, actor);

  it("el lote con ganado pasa a soja en enero: hasta que el ganado no tiene fecha de fin, no se puede", async () => {
    const g = await registrarUsoGanadero({ loteId: c.lote, hectareas: "400", desde: "2026-09-27" }, actor);
    if (!g.ok) throw new Error(g.error);
    const antes = await sembrar({ fechaSiembra: "2027-01-20" });
    expect(!antes.ok && antes.errores.superficieSembrada).toMatch(/800 ha ocupadas.*Ganado 400 ha/);
    await terminarUsoGanadero(g.id, "2027-01-15", actor);
    expect((await sembrar({ fechaSiembra: "2027-01-20" })).ok).toBe(true);
    // Ahora el ganado no puede extenderse más allá del 20/1 sin chocar con la soja
    await expect(registrarUsoGanadero({ loteId: c.lote, hectareas: "100", desde: "2027-02-01" }, actor)).resolves.toMatchObject({ ok: false });
    const l = await intervalosLote(c.lote);
    expect(ocupacionEn(l, 400, d("2026-10-01")).ganado).toBe(400);
  });

  it("trigo y soja de segunda en el mismo ciclo: se puede cuando el trigo libera el lote (fecha estimada o cosecha terminada)", async () => {
    const trigo = await crear(def("siembras"), { loteId: String(c.lote), campaniaId: String(c.campTrigo), cultivoId: String(c.trigo), superficieSembrada: "400", fechaSiembra: "2026-06-15", estado: "SEMBRADA" }, actor);
    if (!trigo.ok) throw new Error(JSON.stringify(trigo.errores));
    expect((await sembrar({ fechaSiembra: "2027-01-05" })).ok).toBe(false); // el trigo ocupa todo el ciclo
    await prisma.cosecha.create({ data: { siembraId: trigo.id, fecha: d("2026-12-20"), toneladas: "1400" } });
    await prisma.siembra.update({ where: { id: trigo.id }, data: { estado: "COSECHADA" } });
    expect((await sembrar({ fechaSiembra: "2027-01-05" })).ok).toBe(true);
  });

  it("fecha estimada de liberación al editar y validaciones del ganado", async () => {
    const trigo = await crear(def("siembras"), { loteId: String(c.lote), campaniaId: String(c.campTrigo), cultivoId: String(c.trigo), superficieSembrada: "400", fechaSiembra: "2026-06-15", estado: "SEMBRADA" }, actor);
    if (!trigo.ok) throw new Error();
    const r = await actualizar(def("siembras"), trigo.id, { loteId: String(c.lote), campaniaId: String(c.campTrigo), cultivoId: String(c.trigo), superficieSembrada: "400", fechaSiembra: "2026-06-15", fechaFin: "2026-12-31", estado: "SEMBRADA" }, actor);
    expect(r.ok).toBe(true);
    expect((await registrarUsoGanadero({ loteId: c.lote, hectareas: "400", desde: "2027-01-01", hasta: "2027-03-01" }, actor)).ok).toBe(true);
    expect(await registrarUsoGanadero({ loteId: c.lote, hectareas: "0", desde: "2027-01-01" }, actor)).toMatchObject({ ok: false });
    expect(await registrarUsoGanadero({ loteId: c.lote, hectareas: "10", desde: "2027-05-01", hasta: "2027-04-01" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/posterior/) });
    expect(await registrarUsoGanadero({ loteId: c.lote, hectareas: "500", desde: "2027-05-01" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/superficie/) });
    const f = await actualizar(def("siembras"), trigo.id, { loteId: String(c.lote), campaniaId: String(c.campTrigo), cultivoId: String(c.trigo), superficieSembrada: "400", fechaSiembra: "2026-06-15", fechaFin: "2026-06-01", estado: "SEMBRADA" }, actor);
    expect(!f.ok && f.errores.fechaFin).toBeTruthy();
  });

  it("alertas: ganado que terminó sin cultivo después y siembra planificada con fecha pasada", async () => {
    const hoy = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    await registrarUsoGanadero({ loteId: c.lote, hectareas: "400", desde: iso(new Date(hoy.getTime() - 90 * 86400000)), hasta: iso(new Date(hoy.getTime() - 10 * 86400000)) }, actor);
    await sembrar({ fechaSiembra: iso(new Date(hoy.getTime() - 5 * 86400000)) });
    const a = (await obtenerAlertas({ permisos: ["siembras.ver", "campos.ver"] })).filter((x) => x.categoria === "LOTES");
    expect(a.map((x) => x.nivel).sort()).toEqual(["media"]); // la soja cargada después cubre el lote; queda la planificada vencida
    await prisma.siembra.deleteMany();
    const b = (await obtenerAlertas({ permisos: ["siembras.ver"] })).filter((x) => x.categoria === "LOTES");
    expect(b[0].texto).toMatch(/terminó .* no hay un cultivo cargado después/);
  });

  it("FB-182: cambiar las fechas de un cultivo controla que el lote no quede ocupado de más", async () => {
    const trigo = await crear(def("siembras"), { loteId: String(c.lote), campaniaId: String(c.campTrigo), cultivoId: String(c.trigo), superficieSembrada: "400", estado: "SEMBRADA", fechaSiembra: "2026-06-20", fechaFin: "2026-12-15" }, actor);
    const soja = await sembrar({ fechaSiembra: "2026-12-20", fechaFin: "2027-05-01" });
    if (!trigo.ok || !soja.ok) throw new Error("no sembró");
    // La soja no puede empezar antes de que el trigo libere el lote
    expect(await cambiarFechasSiembra(soja.id, "2026-12-01", "2027-05-01", actor)).toMatchObject({ ok: false });
    expect(await cambiarFechasSiembra(soja.id, "2027-01-10", "2026-12-31", actor)).toMatchObject({ ok: false, error: expect.stringMatching(/posterior/) });
    // Adelantar el fin del trigo deja sembrar antes
    expect(await cambiarFechasSiembra(trigo.id, "2026-06-20", "2026-11-30", actor)).toEqual({ ok: true });
    expect(await cambiarFechasSiembra(soja.id, "2026-12-01", "", actor)).toEqual({ ok: true });
    const s = await prisma.siembra.findUniqueOrThrow({ where: { id: soja.id } });
    expect([s.fechaSiembra?.toISOString().slice(0, 10), s.fechaFin]).toEqual(["2026-12-01", null]);
  });
});

describe("reporte de ocupación de campos y lotes (FB-022)", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });
  it("% sembrado, con ganado y disponible por campo, con el agrónomo, a la fecha elegida", async () => {
    const { reportePorId } = await import("@/lib/reportes/catalogo");
    const ag = await prisma.agronomo.create({ data: { nombre: "Facundo" } });
    const campo = await prisma.campo.create({ data: { nombre: "El Rincon", agronomoId: ag.id, tenencia: "ALQUILADO" } }); // sin superficie: suma de lotes
    const l1 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "100" } });
    const l8 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "8", superficie: "400" } });
    await prisma.lote.create({ data: { campoId: campo.id, nombre: "9" } }); // sin superficie
    const trigo = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Trigo" } });
    const camp = await prisma.campania.create({ data: { nombre: "Trigo 2026/2027", ciclo: "2026/2027", cultivoId: trigo.id } });
    await prisma.siembra.create({ data: { nombre: "t", campaniaId: camp.id, loteId: l1.id, cultivoId: trigo.id, superficieSembrada: "60", fechaSiembra: d("2026-06-15"), fechaFin: d("2026-12-20"), estado: "SEMBRADA" } });
    await registrarUsoGanadero({ loteId: l8.id, hectareas: "400", desde: "2026-09-27", hasta: "2027-01-15" }, actor);
    const rc = await reportePorId("ocupacion-campos")!.generar({ desde: d("2026-10-01"), hasta: d("2026-10-01"), fecha: d("2026-10-01") });
    const col = (t: string) => rc.columnas.findIndex((c) => c.titulo === t);
    const f = rc.filas[0];
    expect([f[col("Ing. agrónomo")], f[col("Propio / arrendado")], f[col("Superficie (ha)")], f[col("Sembrado (ha)")], f[col("Ganado (ha)")], f[col("Disponible (ha)")], f[col("Ocupado %")], f[col("Lotes sin superficie")]])
      .toEqual(["Facundo", "Arrendado", 500, 60, 400, 40, 92, 1]);
    // En febrero: el trigo liberó y el ganado terminó → todo disponible
    const feb = await reportePorId("ocupacion-campos")!.generar({ desde: d("2027-02-01"), hasta: d("2027-02-01"), fecha: d("2027-02-01") });
    expect(feb.filas[0][col("Disponible %")]).toBe(100);
    const rl = await reportePorId("ocupacion-lotes")!.generar({ desde: d("2026-10-01"), hasta: d("2026-10-01"), fecha: d("2026-10-01") });
    expect(rl.filas.map((x) => [x[1], x[3], x[6]])).toEqual([["1", "Trigo 60 ha", 40], ["8", null, 0], ["9", null, null]]);
    // Filtro por agrónomo
    const otro = await prisma.agronomo.create({ data: { nombre: "Otra" } });
    expect((await reportePorId("ocupacion-campos")!.generar({ desde: d("2026-10-01"), hasta: d("2026-10-01"), agronomo: otro.id })).filas).toHaveLength(0);
  });

});

describe("cultivos sin fechas (colza y soja de primera en la misma campaña)", () => {
  it("un cultivo sin fechas no impide fechar al otro; el ganado se sigue controlando", async () => {
    const { limpiar, adminId } = await import("./helpers");
    const { prisma } = await import("@/lib/db");
    const { cambiarFechasSiembra, validarOcupacion } = await import("@/lib/agro/ocupacion");
    await limpiar();
    const actor = await adminId();
    const campo = await prisma.campo.create({ data: { nombre: "Neumann", superficieTotal: "150" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "150" } });
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const cul = async (nombre: string) => prisma.cultivo.upsert({ where: { nombre }, update: {}, create: { nombre } });
    const colza = await prisma.siembra.create({ data: { nombre: "colza", loteId: lote.id, campaniaId: camp.id, cultivoId: (await cul("Colza")).id, superficieSembrada: "70" } });
    const soja = await prisma.siembra.create({ data: { nombre: "soja", loteId: lote.id, campaniaId: camp.id, cultivoId: (await cul("Soja")).id, superficieSembrada: "150" } });
    // Las fechas del caso real: colza 18/05/2026 → 03/11/2026, soja 20/11/2026 → 15/05/2027
    expect(await cambiarFechasSiembra(colza.id, "2026-05-18", "2026-11-03", actor)).toEqual({ ok: true });
    expect(await cambiarFechasSiembra(soja.id, "2026-11-20", "2027-05-15", actor)).toEqual({ ok: true });
    // Ahora con fechas las dos: si se superponen, no deja
    expect((await cambiarFechasSiembra(soja.id, "2026-11-01", "2027-05-15", actor)).ok).toBe(false);
    // Ganado con fechas: un cultivo sin fechas igual no lo puede pisar
    await prisma.usoGanadero.create({ data: { loteId: lote.id, hectareas: "100", desde: new Date("2026-06-01") } });
    expect(await validarOcupacion(lote.id, { ha: 70, ini: new Date("2026-06-01"), fin: new Date("2027-06-01"), etiqueta: "Maíz 70 ha", sinFecha: true })).toMatch(/Ganado 100 ha/);
  });
});
