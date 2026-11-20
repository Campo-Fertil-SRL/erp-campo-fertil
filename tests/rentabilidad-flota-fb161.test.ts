// FB-161: Rentabilidad de flota. Casos controlados (datos inventados, no reales):
// camión con dos acoplados en el mes · viaje con retorno vacío · viaje con retorno cargado · equipo con depreciación ·
// gasto compartido · equipo sin viajes con costos fijos · equipo dado de baja · cierre de mes y ajustes posteriores.
import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { actualizar, crear } from "@/lib/entidades/servicio";
import {
  cuotaMensual, depreciacionDelMes, estadoDepreciacion, itemsPorConjunto, lineaGastoFlota, lineaGastoViaje, repartirGasto, resumir, retornoDe, sumarLineas, type ItemRF,
} from "@/lib/rentabilidadFlota/calculos";
import { mesFlota, periodoFlota } from "@/lib/rentabilidadFlota/motor";
import { estadoPorNivel, evolucionMensual, itemsDeLinea, rentabilidadPorViaje } from "@/lib/rentabilidadFlota/agregados";
import { anularGastoCompartido, cerrarMes, crearAjuste, diferenciasCierre, guardarGastoCompartido, reabrirMes, registrarDiferencias } from "@/lib/rentabilidadFlota/servicio";
import { resultadoCamiones } from "@/lib/costos/resultadoCamiones";
import { resultadoViaje } from "@/lib/viajes/calculos";
import { adminId, limpiar } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const str = (x: Decimal | null | undefined) => x?.toString() ?? null;
const lineasNoCero = (l: Record<string, Decimal>) => Object.fromEntries(Object.entries(l).filter(([, v]) => !v.isZero()).map(([k, v]) => [k, v.toString()]));

describe("FB-161: fórmulas", () => {
  it("depreciación lineal: cuota, último mes que cierra exacto, baja y valor neto", () => {
    const p = { fechaIncorporacion: d("2026-01-15"), valorAdquisicion: "1000", valorResidual: "0", vidaUtilMeses: 3 };
    expect(str(cuotaMensual(p))).toBe("333.33");
    expect(["2025-12", "2026-01", "2026-02", "2026-03", "2026-04"].map((m) => depreciacionDelMes(p, m).toString())).toEqual(["0", "333.33", "333.33", "333.34", "0"]);
    expect(estadoDepreciacion(p, "2026-02")).toMatchObject({ mesesDepreciados: 2, terminada: false });
    expect(str(estadoDepreciacion(p, "2026-02")!.valorNeto)).toBe("333.34");
    expect(str(estadoDepreciacion(p, "2027-01")!.acumulada)).toBe("1000");
    const conBaja = { ...p, valorResidual: "100", vidaUtilMeses: 9, fechaBaja: d("2026-02-10") };
    expect(["2026-02", "2026-03"].map((m) => depreciacionDelMes(conBaja, m).toString())).toEqual(["100", "0"]);
    expect(estadoDepreciacion(conBaja, "2026-12")).toMatchObject({ mesesDepreciados: 2, dadoDeBaja: true });
    expect(str(estadoDepreciacion(conBaja, "2026-12")!.valorNeto)).toBe("800");
    // Sin datos completos no deprecia
    expect(depreciacionDelMes({ ...p, vidaUtilMeses: null }, "2026-01").toString()).toBe("0");
  });

  it("clasificación de gastos y retornos", () => {
    expect([["PEAJE", null, "peajes"], ["SEGURO", null, "gastosFijos"], ["PATENTE", null, "gastosFijos"], ["VTV", null, "revisionTecnica"], ["LEYES_SOCIALES", null, "leyesSociales"], ["RASTREO", null, "gastosFijos"], ["SEGURO_FLOTA", "Seguro de flota", "gastosFijos"], ["IIBB", "Impuesto automotor", "gastosFijos"]].map(([c, n, l]) => lineaGastoFlota(c!, n, l)))
      .toEqual(["peajes", "seguros", "patentes", "revisionTecnica", "sueldos", "otrosFijos", "seguros", "patentes"]);
    expect([lineaGastoViaje("CARGA_DESCARGA", false), lineaGastoViaje("REPARACION", false), lineaGastoViaje("OTRO", true), lineaGastoViaje("OTRO", false)]).toEqual(["cargaDescarga", "reparacionesViaje", "gastosRetorno", "otrosVariables"]);
    expect(retornoDe({ retornoEstado: "VACIO", kmVaciosRegreso: null, kmIda: 450 }, null)).toEqual({ estado: "VACIO", kmVacioRegreso: 450 });
    expect(retornoDe({ retornoEstado: "VACIO", kmVaciosRegreso: 300, kmIda: 450 }, null)).toEqual({ estado: "VACIO", kmVacioRegreso: 300 });
    expect(retornoDe({ retornoEstado: "CONFIRMADO", kmVaciosRegreso: null, kmIda: 450 }, { kmVacios: 0 }).estado).toBe("CARGADO");
    expect(retornoDe({ retornoEstado: "CONFIRMADO", kmVaciosRegreso: null, kmIda: 450 }, { kmVacios: 80 }).estado).toBe("PARCIAL");
    // Los tipos nuevos de gasto de viaje siguen sumando al costo del viaje
    expect(str(resultadoViaje({ importe: "100", comisionImporte: "0", estado: "FINALIZADO" }, [{ tipo: "CARGA_DESCARGA", importe: "10", anulado: false }, { tipo: "REPARACION", importe: "5", anulado: false }]).costoTotal)).toBe("15");
  });

  it("reparto de un gasto compartido: por km, manual, y partes iguales si nadie tiene base; suma exacta", () => {
    const b = (km: number, porcentaje = 0) => ({ km, viajes: 0, dias: 0, valorAsegurado: 0, porcentaje });
    const r = repartirGasto("100", "KM", new Map([[1, b(2)], [2, b(1)]]));
    expect([str(r.partes.get(1)), str(r.partes.get(2))]).toEqual(["66.67", "33.33"]);
    expect(repartirGasto("100", "KM", new Map([[1, b(0)], [2, b(0)]])).igualesPorFaltaDeBase).toBe(true);
    const m = repartirGasto("10", "MANUAL", new Map([[1, b(0, 60)], [2, b(0, 40)]]));
    expect([str(m.partes.get(1)), str(m.partes.get(2))]).toEqual(["6", "4"]);
  });

  it("conjuntos: lo del viaje va a su conjunto; lo fijo del equipo, por días de asociación, sin perder centavos", () => {
    const base = { mes: "2026-08", origen: "x", origenId: null, fecha: null, concepto: "x" };
    const items: ItemRF[] = [
      { ...base, linea: "fletes", equipoId: 1, importe: "1000", viajeId: 9, camionId: 1, acopladoId: 2 },
      { ...base, linea: "seguros", equipoId: 1, importe: "100", viajeId: null },
      { ...base, linea: "patentes", equipoId: 2, importe: "50", viajeId: null },
      { ...base, linea: "patentes", equipoId: 4, importe: "7", viajeId: null },
    ];
    const pesos = new Map([["2026-08|1", new Map([["1|2", 10], ["1|3", 21]])], ["2026-08|2", new Map([["1|2", 10]])]]);
    const r = itemsPorConjunto(items, pesos, (id) => id !== 1);
    const por = (c: string) => r.filter((i) => i.conjunto === c).reduce((a, i) => a.add(i.importe), new Decimal(0)).toString();
    expect([por("1|2"), por("1|3"), por("|4")]).toEqual([String(1000 + 32.26 + 50), "67.74", "7"]);
    expect(r.reduce((a, i) => a.add(i.importe), new Decimal(0)).toString()).toBe("1157");
  });
});

describe("FB-161: estado de resultados de la flota con datos controlados", () => {
  let actor = 0;
  const c = {} as Record<string, number>;

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const mant = await prisma.estadoEquipo.update({ where: { nombre: "Taller" }, data: { motivoParada: "MANTENIMIENTO" } });
    const tipoC = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const tipoA = await prisma.tipoEquipo.findFirstOrThrow({ where: { categoria: "ACOPLADO" } });
    const eq = (categoria: string, interno: string, patente: string, extra: Record<string, unknown> = {}) => prisma.equipo.create({ data: { categoria, tipoId: categoria === "CAMION" ? tipoC.id : tipoA.id, interno, patente, estadoId: disp.id, ...extra } as never }).then((e) => e.id);
    // Tractor con depreciación: 12.000.000 en 120 meses = 100.000 por mes
    c.c1 = await eq("CAMION", "C-01", "AA001AA", { fechaIncorporacion: d("2026-01-01"), valorAdquisicion: "12000000", valorResidual: "0", vidaUtilMeses: 120 });
    c.c2 = await eq("CAMION", "C-02", "AA002AA"); // sin viajes, con costos fijos
    // Dado de baja (vendido) el 15/08: deprecia agosto y deja de depreciar desde septiembre
    c.c3 = await eq("CAMION", "C-03", "AA003AA", { fechaIncorporacion: d("2026-01-01"), valorAdquisicion: "6000000", valorResidual: "0", vidaUtilMeses: 60, fechaBaja: d("2026-08-15"), motivoBaja: "VENTA", activo: false });
    c.a1 = await eq("ACOPLADO", "A-01", "AC001AC");
    c.a2 = await eq("ACOPLADO", "A-02", "AC002AC");
    // El tractor C-01 llevó dos acoplados en agosto: A-01 del 1 al 10 y A-02 desde el 11
    await prisma.asignacionEquipo.createMany({ data: [
      { camionId: c.c1, acopladoId: c.a1, desde: d("2026-08-01"), hasta: d("2026-08-10") },
      { camionId: c.c1, acopladoId: c.a2, desde: d("2026-08-11") },
    ] });
    // C-02 estuvo en mantenimiento 5 días
    await prisma.historialEstadoEquipo.create({ data: { equipoId: c.c2, estadoId: mant.id, desde: d("2026-08-10"), hasta: d("2026-08-15") } });
    c.ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Prueba", dni: "30111222" } })).id;
    c.cli = (await prisma.cliente.create({ data: { razonSocial: "Cliente de prueba SA" } })).id;
    c.zona = (await prisma.zona.upsert({ where: { nombre: "Larga distancia" }, update: {}, create: { nombre: "Larga distancia", tipo: "LARGA_DISTANCIA" } })).id;
    c.o = (await prisma.lugar.create({ data: { nombre: "Origen prueba" } })).id;
    c.dst = (await prisma.lugar.create({ data: { nombre: "Destino prueba", zonaId: c.zona } })).id;
    const viaje = (o: Record<string, unknown>) => prisma.viaje.create({ data: { clienteId: c.cli, origenId: c.o, destinoId: c.dst, estado: "FINALIZADO", camionId: c.c1, choferId: c.ch, ...o } as never }).then((v) => v.id);
    // Viaje con retorno vacío (sin km del regreso: se toman los de la ida)
    c.v1 = await viaje({ fecha: d("2026-08-05"), acopladoId: c.a1, importe: "1000000", comisionImporte: "100000", kmReales: 500, kmCargados: 500, retornoEstado: "VACIO" });
    // Viaje con retorno cargado (el retorno es otro viaje que apunta a su ida)
    c.v2 = await viaje({ fecha: d("2026-08-20"), acopladoId: c.a2, importe: "800000", comisionImporte: "80000", kmReales: 400, kmCargados: 400, retornoEstado: "CONFIRMADO" });
    c.v3 = await viaje({ fecha: d("2026-08-22"), acopladoId: c.a2, importe: "300000", comisionImporte: "30000", kmReales: 400, kmCargados: 400, viajeIdaId: c.v2, retornoEstado: "NO_APLICA" });
    await viaje({ fecha: d("2026-08-25"), acopladoId: c.a2, importe: "999999", estado: "PENDIENTE" }); // no devengado
    await prisma.gastoViaje.createMany({ data: [
      { viajeId: c.v1, tipo: "PEAJE", importe: "20000", fecha: d("2026-08-05") },
      { viajeId: c.v2, tipo: "CARGA_DESCARGA", importe: "15000", fecha: d("2026-08-20") },
      { viajeId: c.v3, tipo: "OTRO", importe: "5000", fecha: d("2026-08-22") },
    ] });
    // Combustible: una carga sin viaje (300.000, 400 l) y otra imputada al viaje 2 (100.000, 100 l)
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-05"), equipoId: c.c1, litros: "400", precioLitro: "750", importe: "300000" } });
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-08-20"), equipoId: c.c1, viajeId: c.v2, litros: "100", precioLitro: "1000", importe: "100000" } });
    await prisma.kmMensualEquipo.create({ data: { equipoId: c.c1, mes: d("2026-08-01"), km: 2000 } });
    const cat = async (codigo: string) => (await prisma.categoriaGastoFlota.findUniqueOrThrow({ where: { codigo } })).id;
    const gasto = (equipoId: number, categoria: string, importe: string) => prisma.gastoFlota.create({ data: { equipoId, fecha: d("2026-08-01"), categoria, descripcion: categoria, importe } });
    await gasto(c.c1, "SEGURO", "60000");
    await gasto(c.a1, "PATENTE", "10000");
    await gasto(c.c2, "SEGURO", "50000");
    await prisma.mantenimiento.create({ data: { equipoId: c.a2, fecha: d("2026-08-12"), tipo: "CORRECTIVO", servicio: "Frenos", costoTotal: "40000" } });
    await prisma.ingresoFlota.create({ data: { equipoId: c.a2, fecha: d("2026-08-18"), tipo: "SERVICIO_ADICIONAL", descripcion: "Estadía cobrada", importe: "50000" } });
    // Gastos compartidos: seguro por km (C-02 no hizo km → todo a C-01), otro 60/40 manual, y uno general de flota
    const eqs = (...ids: number[]) => ids.map((equipoId) => ({ equipoId }));
    expect((await guardarGastoCompartido({ fecha: "2026-08-03", categoriaId: String(await cat("SEGURO")), descripcion: "Seguro de flota", importe: "30000", alcance: "COMPARTIDO", criterio: "KM", equipos: eqs(c.c1, c.c2) }, actor)).ok).toBe(true);
    expect((await guardarGastoCompartido({ fecha: "2026-08-03", categoriaId: String(await cat("OTRO")), descripcion: "Lavadero", importe: "10000", alcance: "COMPARTIDO", criterio: "MANUAL", equipos: [{ equipoId: c.c1, porcentaje: "60" }, { equipoId: c.c2, porcentaje: "40" }] }, actor)).ok).toBe(true);
    expect((await guardarGastoCompartido({ fecha: "2026-08-03", categoriaId: String(await cat("OTRO")), descripcion: "Sistema de rastreo (cuenta general)", importe: "25000", alcance: "GENERAL", criterio: "", equipos: [] }, actor)).ok).toBe(true);
  });

  const cat = async () => new Map((await prisma.equipo.findMany({ select: { id: true, categoria: true } })).map((e) => [e.id, e.categoria]));

  it("por tractor: ingresos devengados, variables, fijos, depreciación y EBIT; equipo sin viajes y dado de baja", async () => {
    const meses = await periodoFlota("2026-08", "2026-08");
    expect(meses[0].noDevengados).toBe(1);
    const e = estadoPorNivel(meses, "camion", await cat());
    const f = (id: number) => e.filas.find((x) => x.clave === String(id))!;
    expect(lineasNoCero(f(c.c1).lineas)).toEqual({
      fletes: "1800000", retornos: "300000", combustible: "400000", peajes: "20000", comisiones: "210000", cargaDescarga: "15000", gastosRetorno: "5000",
      seguros: "90000", otrosFijos: "6000", depreciacion: "100000",
    });
    expect(str(f(c.c1).resumen.ebit)).toBe("1254000");
    expect(str(f(c.c1).resumen.rentabilidad)).toBe("59.7");
    // Equipo sin viajes con costos fijos: resultado negativo, sin km
    expect(lineasNoCero(f(c.c2).lineas)).toEqual({ seguros: "50000", otrosFijos: "4000" });
    expect([str(f(c.c2).resumen.ebit), f(c.c2).indicadores.ingresoKm, f(c.c2).ind.parado.MANTENIMIENTO]).toEqual(["-54000", null, 5]);
    // Dado de baja el 15/08: deprecia agosto
    expect(str(f(c.c3).lineas.depreciacion)).toBe("100000");
    // Indicadores del tractor
    expect(f(c.c1).ind).toMatchObject({ km: 2000, kmCargados: 1300, litros: 500, viajes: 3, viajesSinRetorno: 1, retornosCargados: 1, retornosVacios: 1, diasTrabajando: 3 });
    expect(f(c.c1).indicadores).toMatchObject({ pctCargados: 65, pctVacios: 35, litros100: 25 });
    expect(str(f(c.c1).indicadores.resultadoKm)).toBe("627");
    // Acoplados: centro de costo (sin parte del flete)
    const a = estadoPorNivel(meses, "acoplado", await cat());
    expect(a.filas.map((x) => [x.clave, str(x.resumen.ebit)]).sort()).toEqual([[String(c.a1), "-10000"], [String(c.a2), "10000"]].sort());
    // Flota: suma sin duplicar + generales aparte
    const fl = estadoPorNivel(meses, "flota", await cat());
    expect([str(fl.total.resumen.ebit), str(fl.totalGenerales), str(fl.resultadoDespuesDeGenerales)]).toEqual(["1100000", "25000", "1075000"]);
    // Septiembre: el dado de baja ya no deprecia; el tractor sigue
    const sep = estadoPorNivel(await periodoFlota("2026-09", "2026-09"), "camion", await cat());
    expect([str(sep.filas.find((x) => x.clave === String(c.c1))?.lineas.depreciacion), sep.filas.find((x) => x.clave === String(c.c3))]).toEqual(["100000", undefined]);
  });

  it("por conjunto: el tractor con dos acoplados reparte sus fijos por días; la suma de conjuntos es la de la flota", async () => {
    const meses = await periodoFlota("2026-08", "2026-08");
    const e = estadoPorNivel(meses, "conjunto", await cat());
    const k1 = `${c.c1}|${c.a1}`, k2 = `${c.c1}|${c.a2}`;
    const ebit = (k: string) => Number(e.filas.find((x) => x.clave === k)!.resumen.ebit);
    // Fijos y combustible sin viaje de C-01 (496.000) → 10/31 al conjunto con A-01 y 21/31 al de A-02
    expect(ebit(k1)).toBeCloseTo(710000, 1);
    expect(ebit(k2)).toBeCloseTo(544000, 1);
    expect(str(e.total.resumen.ebit)).toBe("1100000");
    // Trazabilidad: lo que compone el seguro del conjunto con A-01 dice de dónde sale la parte
    const det = itemsDeLinea(meses, "conjunto", k1, "seguros", await cat());
    expect(det.every((i) => i.reparto?.includes("parte del conjunto: 10 de 31 días"))).toBe(true);
    // El gasto compartido conserva el registro original y dice cómo se repartió
    const seg = itemsDeLinea(meses, "camion", String(c.c1), "seguros", await cat());
    expect(seg.find((i) => i.origen === "gasto_compartido")?.reparto).toContain("Kilómetros recorridos en el mes: 2.000 de 2.000");
  });

  it("por viaje: retorno cargado suma ingreso y km; el regreso vacío vuelve no rentable un viaje", async () => {
    // Septiembre: viaje corto con regreso vacío
    const v5 = (await prisma.viaje.create({ data: { clienteId: c.cli, origenId: c.o, destinoId: c.dst, estado: "FINALIZADO", camionId: c.c1, acopladoId: c.a2, choferId: c.ch, fecha: d("2026-09-10"), importe: "100000", comisionImporte: "10000", kmReales: 300, kmCargados: 300, retornoEstado: "VACIO", kmVaciosRegreso: 300 } })).id;
    await prisma.cargaCombustible.create({ data: { fecha: d("2026-09-10"), equipoId: c.c1, litros: "120", precioLitro: "1000", importe: "120000" } });
    const filas = rentabilidadPorViaje(await periodoFlota("2026-08", "2026-09"));
    expect(filas.map((x) => x.viaje.id)).toEqual([c.v1, c.v2, v5]); // el retorno va con su ida
    const [f1, f2, f5] = filas;
    // Retorno vacío de 500 km (los de la ida): combustible estimado a $150/km (300.000 / 2.000 km del mes)
    expect([f1.viaje.retorno, f1.kmIda, f1.kmRetorno, f1.kmCargados, f1.kmVacios, str(f1.combustible), str(f1.resultado), f1.alerta]).toEqual(["VACIO", 500, 500, 500, 500, "150000", "730000", null]);
    // Retorno cargado: ida + vuelta; combustible real de la ida + estimado de la vuelta
    expect([f2.viaje.retorno, f2.kmTotal, f2.kmCargados, str(f2.ingresoIda), str(f2.ingresoRetorno), str(f2.combustible), str(f2.otros), str(f2.resultado)]).toEqual(["CARGADO", 800, 800, "800000", "300000", "160000", "20000", "810000"]);
    expect([str(f2.ingresoKm), str(f2.costoKm), str(f2.resultadoKm)]).toEqual(["1375", "362.5", "1012.5"]);
    // Sin el regreso vacío daba +30.000; con él, −30.000
    expect([str(f5.resultadoSinRegreso), str(f5.resultado), f5.alerta]).toEqual(["30000", "-30000", "El regreso vacío vuelve no rentable el viaje"]);
    // Filtros por chofer / tipo
    expect(rentabilidadPorViaje(await periodoFlota("2026-08", "2026-08"), { tipoViaje: "RETORNO" })).toEqual([]);
  });

  it("filtro por cliente: solo lo de sus viajes; evolución mensual", async () => {
    const meses = await periodoFlota("2026-08", "2026-09");
    const e = estadoPorNivel(meses, "camion", await cat(), { clienteId: c.cli });
    expect(lineasNoCero(e.filas[0].lineas)).toEqual({ fletes: "1800000", retornos: "300000", combustible: "100000", peajes: "20000", comisiones: "210000", cargaDescarga: "15000", gastosRetorno: "5000" });
    const ev = evolucionMensual(meses, "camion", String(c.c1), await cat());
    expect(ev.map((m) => [m.mes, str(m.resumen.ebit)])).toEqual([["2026-08", "1254000"], ["2026-09", "-100000"]]);
  });

  it("cierre de mes: conserva la foto; lo cargado después se registra como ajuste; reabrir vuelve al cálculo en vivo", async () => {
    expect((await cerrarMes("2026-08", actor)).ok).toBe(true);
    expect((await cerrarMes("2026-08", actor)).ok).toBe(false);
    expect((await cerrarMes(new Date().toISOString().slice(0, 7), actor)).ok).toBe(false); // el mes en curso no
    await prisma.gastoFlota.create({ data: { equipoId: c.c2, fecha: d("2026-08-20"), categoria: "OTRO", descripcion: "Cargado tarde", importe: "5000" } });
    const ebitC2 = async () => str(estadoPorNivel([await mesFlota("2026-08")], "camion", await cat()).filas.find((x) => x.clave === String(c.c2))!.resumen.ebit);
    expect(await ebitC2()).toBe("-54000"); // la foto no cambia
    expect((await diferenciasCierre("2026-08")).map((x) => [x.equipoId, x.linea, str(x.diferencia)])).toEqual([[c.c2, "otrosFijos", "5000"]]);
    expect(await registrarDiferencias("2026-08", actor)).toEqual({ ok: true, cantidad: 1 });
    expect(await ebitC2()).toBe("-59000");
    expect(await diferenciasCierre("2026-08")).toEqual([]);
    // Ajuste manual: solo sobre meses cerrados
    expect((await crearAjuste({ mes: "2026-09", equipoId: c.c1, linea: "otrosFijos", importe: "1000", motivo: "x" }, actor)).ok).toBe(false);
    expect((await crearAjuste({ mes: "2026-08", equipoId: c.c2, linea: "otrosFijos", importe: "-1000", motivo: "Bonificación" }, actor)).ok).toBe(true);
    expect(await ebitC2()).toBe("-58000");
    expect((await reabrirMes("2026-08", "Corrección", actor)).ok).toBe(true);
    expect(await ebitC2()).toBe("-59000"); // en vivo: con el gasto tardío, sin los ajustes
    expect(await prisma.auditoria.count({ where: { modulo: "rentabilidad-flota" } })).toBeGreaterThanOrEqual(4);
  });

  it("gasto compartido: validaciones, anulación, y el resultado de camiones también lo incluye", async () => {
    expect((await guardarGastoCompartido({ fecha: "2026-08-03", categoriaId: "", descripcion: "", importe: "0", alcance: "COMPARTIDO", criterio: "MANUAL", equipos: [{ equipoId: c.c1, porcentaje: "50" }, { equipoId: c.c2, porcentaje: "20" }] }, actor)).errores)
      .toMatchObject({ categoriaId: expect.any(String), descripcion: expect.any(String), importe: expect.any(String), equipos: "Los porcentajes tienen que sumar 100" });
    const r = await resultadoCamiones("2026-08", "2026-08");
    // Compartidos (30.000 + 10.000) a los tractores y el general (25.000) sin camión asignado
    expect(str(r.total.lineas.gastosFijos)).toBe(String(60000 + 10000 + 50000 + 30000));
    expect(str(r.total.lineas.otros)).toBe(String(10000 + 25000));
    const g = await prisma.gastoCompartidoFlota.findFirstOrThrow({ where: { alcance: "GENERAL" } });
    await anularGastoCompartido(g.id, actor);
    expect(str(estadoPorNivel(await periodoFlota("2026-08", "2026-08"), "flota", await cat()).totalGenerales)).toBe("0");
  });

  it("historial tractor + acoplado: se registra al armar y al cambiar el equipo", async () => {
    await prisma.asignacionEquipo.deleteMany();
    const def = obtenerEntidad("unidades")!;
    const u = await crear(def, { nombre: "Equipo 1", camionId: String(c.c2), acopladoId: String(c.a1) }, actor) as { ok: true; id: number };
    expect(u.ok).toBe(true);
    // Simula que se armó hace unos días (si no, el cambio de hoy reemplaza el tramo de hoy)
    await prisma.asignacionEquipo.updateMany({ data: { desde: d("2026-08-01") } });
    expect((await actualizar(def, u.id, { nombre: "Equipo 1", camionId: String(c.c2), acopladoId: String(c.a2) }, actor)).ok).toBe(true);
    const h = await prisma.asignacionEquipo.findMany({ where: { activo: true }, orderBy: { id: "asc" } });
    expect(h.map((x) => [x.camionId, x.acopladoId, x.hasta === null])).toEqual([[c.c2, c.a1, false], [c.c2, c.a2, true]]);
    // Sin cambios de tractor/acoplado no agrega tramos
    await actualizar(def, u.id, { nombre: "Equipo uno", camionId: String(c.c2), acopladoId: String(c.a2) }, actor);
    expect(await prisma.asignacionEquipo.count({ where: { activo: true } })).toBe(2);
  });

  it("totales: la suma de resumir(sumarLineas) coincide con el EBIT de cada fila", async () => {
    const meses = await periodoFlota("2026-08", "2026-08");
    const items = meses.flatMap((m) => m.items.filter((i) => i.equipoId !== null));
    expect(str(resumir(sumarLineas(items)).ebit)).toBe("1100000");
  });

  it("FB-243: los viajes de clientes internos y los movimientos internos son ingreso en «Movimiento interno», a su tarifa", async () => {
    const cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", interno: true } })).id;
    const base = { origenId: c.o, destinoId: c.dst, estado: "FINALIZADO", camionId: c.c3, choferId: c.ch, fecha: d("2026-08-12") };
    await prisma.viaje.create({ data: { ...base, clienteId: cf, importe: "400000" } as never });
    await prisma.viaje.create({ data: { ...base, clienteId: c.cli, movimientoInterno: true, importe: "100000" } as never });
    const e = estadoPorNivel(await periodoFlota("2026-08", "2026-08"), "camion", await cat());
    const f = e.filas.find((x) => x.clave === String(c.c3))!;
    expect([str(f.lineas.movimientoInterno), str(f.lineas.fletes), str(f.resumen.ingresos)]).toEqual(["500000", "0", "500000"]);
  });
});
