import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { ingresarStock, ajustarStock } from "@/lib/agro/stock";
import { crearLabor, anularLabor } from "@/lib/agro/labores";
import { crearGasto } from "@/lib/agro/gastos";
import { resultadoDeSiembra } from "@/lib/agro/resultados";
import { calcularComisionAgricola, cambiarEstadoComision } from "@/lib/agro/comisiones";
import { guardarViaje, cambiarEstadoViaje, agregarGasto } from "@/lib/viajes/servicio";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;
let actor = 0;
const c = {} as Record<string, number>;

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  const campania = await prisma.campania.create({ data: { nombre: "2026/2027", estado: "EN_CURSO" } });
  const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "500" } });
  const l1 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "L1", superficie: "100" } });
  const l2 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "L2", superficie: "300" } });
  const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
  const s1 = await crear(def("siembras"), { campaniaId: String(campania.id), loteId: String(l1.id), cultivoId: String(soja.id), superficieSembrada: "100", estado: "SEMBRADA" }, actor);
  const s2 = await crear(def("siembras"), { campaniaId: String(campania.id), loteId: String(l2.id), cultivoId: String(soja.id), superficieSembrada: "300", estado: "SEMBRADA" }, actor);
  if (!s1.ok || !s2.ok) throw new Error("siembras");
  const glifo = await prisma.articulo.create({ data: { nombre: "Glifosato", tipo: "INSUMO_AGRO", categoria: "HERBICIDA", unidad: "L" } });
  const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
  const pulv = await prisma.tipoLabor.findUniqueOrThrow({ where: { nombre: "Pulverización" } });
  const cat = await prisma.categoriaGasto.findUniqueOrThrow({ where: { nombre: "Alquiler" } });
  Object.assign(c, { campania: campania.id, campo: campo.id, l1: l1.id, l2: l2.id, soja: soja.id, s1: s1.id, s2: s2.id, glifo: glifo.id, dep: dep.id, pulv: pulv.id, cat: cat.id });
});

const fecha = new Date("2026-10-01T00:00:00Z");

describe("siembras y cosechas", () => {
  it("genera el nombre, valida superficie contra el lote y calcula el ingreso de la cosecha", async () => {
    const s = await prisma.siembra.findUniqueOrThrow({ where: { id: c.s1 } });
    expect(s.nombre).toBe("2026/2027 · La Esperanza · L1 · Soja");
    const maiz = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Maíz" } });
    const mal = await crear(def("siembras"), { campaniaId: String(c.campania), loteId: String(c.l1), cultivoId: String(maiz.id), superficieSembrada: "150", estado: "SEMBRADA" }, actor);
    expect(mal.ok).toBe(false);
    if (!mal.ok) expect(mal.errores.superficieSembrada).toMatch(/100/);
    const dup = await crear(def("siembras"), { campaniaId: String(c.campania), loteId: String(c.l1), cultivoId: String(c.soja), superficieSembrada: "50", estado: "SEMBRADA" }, actor);
    expect(dup.ok).toBe(false);
    const co = await crear(def("cosechas"), { siembraId: String(c.s1), fecha: "2027-04-10", toneladas: "350,5", precioTn: "300000" }, actor);
    if (!co.ok) throw new Error(JSON.stringify(co.errores));
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { id: co.id } })).ingreso.toString()).toBe("105150000");
    await actualizar(def("cosechas"), co.id, { siembraId: String(c.s1), fecha: "2027-04-10", toneladas: "350,5", precioTn: "310000" }, actor);
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { id: co.id } })).ingreso.toString()).toBe("108655000");
  });
});

describe("stock y labores", () => {
  it("costo promedio, consumo en labor, stock insuficiente y anulación con devolución", async () => {
    await ingresarStock({ articuloId: c.glifo, depositoId: c.dep, cantidad: "100", costoUnitario: "5000", fecha }, actor);
    await ingresarStock({ articuloId: c.glifo, depositoId: c.dep, cantidad: "100", costoUnitario: "7000", fecha }, actor);
    const saldo = () => prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: c.glifo, depositoId: c.dep } } });
    expect((await saldo()).costoPromedio.toString()).toBe("6000");
    const r = await crearLabor({ fecha: "2026-10-05", campaniaId: String(c.campania), loteId: String(c.l1), siembraId: String(c.s1), tipoLaborId: String(c.pulv), hectareas: "100", costoServicio: "900000",
      insumos: [{ articuloId: String(c.glifo), depositoId: String(c.dep), dosisHa: "1,5" }] }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const l = await prisma.labor.findUniqueOrThrow({ where: { id: r.id } });
    expect([l.costoInsumos.toString(), l.costoTotal.toString()]).toEqual(["900000", "1800000"]); // 150 l × 6000
    expect((await saldo()).cantidad.toString()).toBe("50");
    const sin = await crearLabor({ fecha: "2026-10-06", campaniaId: String(c.campania), loteId: String(c.l2), tipoLaborId: String(c.pulv), hectareas: "300", insumos: [{ articuloId: String(c.glifo), depositoId: String(c.dep), cantidad: "60" }] }, actor);
    expect(sin.ok).toBe(false);
    if (!sin.ok) expect(sin.errores._).toMatch(/insuficiente/);
    expect(await prisma.labor.count()).toBe(1); // la labor fallida no quedó a medias
    await anularLabor(r.id, actor, "error de carga");
    expect((await saldo()).cantidad.toString()).toBe("200");
    expect((await prisma.labor.findUniqueOrThrow({ where: { id: r.id } })).anulada).toBe(true);
    const aj = await ajustarStock({ articuloId: c.glifo, depositoId: c.dep, cantidadContada: "195", motivo: "conteo", fecha }, actor);
    expect(aj.diferencia).toBe("-5");
    expect(await prisma.movimientoStock.count({ where: { articuloId: c.glifo } })).toBe(5); // 2 ingresos, consumo, devolución, ajuste
  });
});

describe("gastos, resultado y comisiones", () => {
  it("gasto prorrateado por hectáreas; resultado con insumos, labores, gastos y transporte propio y contratado", async () => {
    await ingresarStock({ articuloId: c.glifo, depositoId: c.dep, cantidad: "1000", costoUnitario: "6000", fecha }, actor);
    const lab = await crearLabor({ fecha: "2026-10-05", campaniaId: String(c.campania), loteId: String(c.l1), siembraId: String(c.s1), tipoLaborId: String(c.pulv), hectareas: "100", costoServicio: "900000", insumos: [{ articuloId: String(c.glifo), depositoId: String(c.dep), cantidad: "150" }] }, actor);
    expect(lab.ok).toBe(true);
    const g = await crearGasto({ fecha: "2026-10-01", campaniaId: String(c.campania), categoriaId: String(c.cat), descripcion: "Alquiler", importe: "40000000", clase: "INDIRECTO", metodo: "HECTAREAS" }, actor);
    expect(g.ok).toBe(true);
    const dist = await prisma.gastoDistribucion.findMany({ orderBy: { siembraId: "asc" } });
    expect(dist.map((x) => x.importe.toString())).toEqual(["10000000", "30000000"]);
    const co = await crear(def("cosechas"), { siembraId: String(c.s1), fecha: "2027-04-10", toneladas: "350", precioTn: "300000" }, actor);
    if (!co.ok) throw new Error();
    // viaje propio vinculado a la cosecha
    const zona = await prisma.zona.findUniqueOrThrow({ where: { nombre: "Regional" } });
    const o = await prisma.lugar.create({ data: { nombre: "Campo", zonaId: zona.id } });
    const d = await prisma.lugar.create({ data: { nombre: "Puerto", zonaId: zona.id } });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Acopio" } });
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const cam = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C1", patente: "AB123CD", estadoId: disp.id } });
    const ch = await prisma.chofer.create({ data: { apellido: "G", nombre: "R", dni: "28123456", porcentajeComision: "8" } });
    const uni = await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: cam.id } });
    const campo = (await prisma.siembra.findUniqueOrThrow({ where: { id: c.s1 }, include: { lote: true } })).lote.campoId;
    const propia = { mercaderiaPropia: "1", campoId: String(campo), cosechaId: String(co.id) };
    const v1 = await guardarViaje({ fecha: "2027-04-11", clienteId: String(cli.id), origenId: String(o.id), destinoId: String(d.id), toneladas: "30", unidadId: String(uni.id), choferId: String(ch.id), tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "1000000", tarifaChoferModalidad: "POR_VIAJE", tarifaChoferValor: "1000000", ...propia }, null, actor);
    if (!v1.ok) throw new Error(JSON.stringify(v1.errores));
    await agregarGasto(v1.id, { tipo: "PEAJE", descripcion: "", importe: "20000", fecha: "2027-04-11" }, actor);
    // flete contratado (sin camión ni chofer propio)
    const transp = await prisma.proveedor.create({ data: { razonSocial: "Fletes SRL" } });
    const v2 = await guardarViaje({ fecha: "2027-04-12", clienteId: String(cli.id), origenId: String(o.id), destinoId: String(d.id), toneladas: "30", tipoTransporte: "CONTRATADO", transportistaId: String(transp.id), unidadId: String(uni.id), tarifaFleteroModalidad: "POR_VIAJE", tarifaFleteroValor: "900000", ...propia }, null, actor);
    if (!v2.ok) throw new Error(JSON.stringify(v2.errores));
    const v2d = await prisma.viaje.findUniqueOrThrow({ where: { id: v2.id } });
    expect([v2d.camionId, v2d.estado]).toEqual([null, "EN_VIAJE"]);
    await cambiarEstadoViaje(v2.id, "FINALIZADO", actor);

    const r = await resultadoDeSiembra(c.s1);
    expect(r.resultado.insumos.toString()).toBe("900000");
    expect(r.resultado.labores.toString()).toBe("900000");
    expect(r.resultado.gastos.toString()).toBe("10000000");
    expect(r.resultado.transporte.toString()).toBe("1000000"); // propio: 80.000 chofer + 20.000 peaje; tercero: 900.000 al fletero
    expect(r.resultado.ingreso.toString()).toBe("105000000");
    expect(r.rendimiento.kgHa?.toString()).toBe("3500");
    expect(r.resultado.margen.toString()).toBe("92200000");
  });

  it("comisión por escala con snapshot: cambiar la regla no altera lo calculado; aprobada no se recalcula", async () => {
    const co = await crear(def("cosechas"), { siembraId: String(c.s1), fecha: "2027-04-10", toneladas: "300", precioTn: "100000" }, actor);
    if (!co.ok) throw new Error();
    const regla = await crear(def("reglas-comision-agricola"), { nombre: "Agrónomo", beneficiario: "Ing. Pérez", cultivoId: String(c.soja), base: "INGRESO", escalas: "0-2500: 1\n2500-3500: 1,5\n3500-: 2", vigenciaDesde: "2026-01-01" }, actor);
    if (!regla.ok) throw new Error(JSON.stringify(regla.errores));
    const com = await calcularComisionAgricola(c.s1, regla.id, actor);
    expect([com.rendimientoKgHa.toString(), com.porcentaje.toString(), com.importe.toString()]).toEqual(["3000", "1.5", "450000"]);
    await prisma.reglaComisionAgricola.update({ where: { id: regla.id }, data: { escalas: "0-: 10" } });
    expect((await prisma.comisionAgricola.findUniqueOrThrow({ where: { id: com.id } })).importe.toString()).toBe("450000");
    await cambiarEstadoComision(com.id, "APROBADA", actor);
    await expect(calcularComisionAgricola(c.s1, regla.id, actor)).rejects.toThrow(/APROBADA/);
    await expect(calcularComisionAgricola(c.s2, regla.id, actor)).rejects.toThrow(/cosecha/);
  });
});
