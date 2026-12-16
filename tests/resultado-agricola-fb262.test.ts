// FB-262: estado de resultados agrícola por empresa / campo / campaña / cultivo / lote, producción y comercialización.
// Los 14 casos pedidos, cada uno con el cálculo de referencia hecho a mano en el comentario.
import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { valorizarCosechas } from "@/lib/planta/contratos";
import { registrarPagoArrendamiento } from "@/lib/agro/arrendamiento";
import { estadoAgricola, repartir } from "@/lib/agro/estadoResultados";
import { agrupar, cargarResultadoAgricola, comercializacion, filtrar, imputarACultivos, indicadores, type Grupo } from "@/lib/agro/resultadoAgricola";
import { cerrarCampania, reabrirCampania, campaniaCerrada } from "@/lib/agro/cierreAgricola";
import { adminId, limpiar } from "./helpers";

const f = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: { toString(): string } | null | undefined) => (x == null ? null : new Decimal(x.toString()).toDecimalPlaces(2).toString());
const CICLO = "2026/2027";
beforeEach(async () => { await limpiar(); });

// ───────── Datos de prueba ─────────
async function base() {
  const pSoja = await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: { esCereal: true }, create: { nombre: "Soja", esCereal: true } });
  const pMaiz = await prisma.productoCarga.upsert({ where: { nombre: "Maíz" }, update: { esCereal: true }, create: { nombre: "Maíz", esCereal: true } });
  const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: { productoCargaId: pSoja.id }, create: { nombre: "Soja", productoCargaId: pSoja.id } });
  const maiz = await prisma.cultivo.upsert({ where: { nombre: "Maíz" }, update: { productoCargaId: pMaiz.id }, create: { nombre: "Maíz", productoCargaId: pMaiz.id } });
  const camp = await prisma.campania.create({ data: { nombre: CICLO, ciclo: CICLO } });
  const tSiembra = await prisma.tipoLabor.upsert({ where: { nombre: "Siembra" }, create: { nombre: "Siembra" }, update: {} });
  // Pizarra: soja $ 300.000/t todo abril; maíz $ 200.000/t
  await prisma.cotizacion.createMany({ data: [
    { tipo: "SOJA", fecha: f("2027-04-01"), valor: "300000", fuente: "MANUAL" }, { tipo: "SOJA", fecha: f("2027-04-20"), valor: "310000", fuente: "MANUAL" },
    { tipo: "MAIZ", fecha: f("2027-04-01"), valor: "200000", fuente: "MANUAL" },
    { tipo: "DOLAR", fecha: f("2025-06-01"), valor: "1000", fuente: "MANUAL" }, // el arrendamiento se valúa con el dólar
  ] });
  const comprador = await prisma.cliente.create({ data: { razonSocial: "Acopio Norte" } });
  return { pSoja, pMaiz, soja, maiz, camp, tSiembra, comprador };
}
type B = Awaited<ReturnType<typeof base>>;
async function campo(nombre: string, lotes: number[], arriendoHa?: string) {
  const c = await prisma.campo.create({ data: { nombre, superficieTotal: String(lotes.reduce((a, x) => a + x, 0)), tenencia: arriendoHa ? "ALQUILADO" : "PROPIO" } });
  if (arriendoHa) await prisma.contratoArrendamiento.create({ data: { campoId: c.id, forma: "MONTO_HA", moneda: "ARS", valorHa: arriendoHa } });
  const ls = [];
  for (const [i, ha] of lotes.entries()) ls.push(await prisma.lote.create({ data: { campoId: c.id, nombre: String(i + 1), superficie: String(ha) } }));
  return { c, ls };
}
const sembrar = (b: B, loteId: number, cultivoId: number, ha: string, camp = b.camp) => prisma.siembra.create({ data: { nombre: `s${loteId}-${cultivoId}-${camp.id}`, campaniaId: camp.id, loteId, cultivoId, superficieSembrada: ha, estado: "SEMBRADA" } });
const cosechar = (siembraId: number, fecha: string, tn: string) => prisma.cosecha.create({ data: { siembraId, fecha: f(fecha), toneladas: tn } });
const labor = (b: B, s: { id: number; loteId: number; campaniaId: number }, importe: string, fecha = "2026-11-10") =>
  prisma.labor.create({ data: { fecha: f(fecha), campaniaId: s.campaniaId, loteId: s.loteId, siembraId: s.id, tipoLaborId: b.tSiembra.id, hectareas: "1", costoServicio: importe } });
const contrato = (b: B, numero: string, tn: string, fijaciones: { fecha: string; tn: string; precio: string }[], productoId = b.pSoja.id) =>
  prisma.contratoCereal.create({ data: { numero, fecha: f("2027-03-01"), compradorId: b.comprador.id, productoId, toneladas: tn, fijaciones: { create: fijaciones.map((x) => ({ fecha: f(x.fecha), toneladas: x.tn, precio: x.precio, moneda: "ARS" })) } } });

async function resultado(ciclos = [CICLO]) {
  await valorizarCosechas();
  return cargarResultadoAgricola({ ciclos });
}
const empresa = (r: Awaited<ReturnType<typeof resultado>>) => agrupar(r.filas, r.produccion, "empresa")[0];
const porNombre = (gs: Grupo[], n: string) => gs.find((g) => g.nombre === n || g.nombre.endsWith(n))!;

describe("FB-262: estado de resultados agrícola", () => {
  it("1) un solo cultivo: ingresos, costos directos e indirectos, resultado e indicadores", async () => {
    const b = await base();
    const { ls } = await campo("A", [100], "1000");
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await labor(b, si, "5000000");
    await cosechar(si.id, "2027-04-01", "300");
    const g = empresa(await resultado());
    // Ingreso 300 t × 300.000 = 90.000.000 · directos 5.000.000 · arrendamiento 100 ha × 1.000 = 100.000
    expect([s(g.ingresos.ars), s(g.directos.ars), s(g.indirectos.ars), s(g.resultado.ars)]).toEqual(["90000000", "5000000", "100000", "84900000"]);
    const i = indicadores(g, "ARS");
    expect([s(i.ingresoHa), s(i.costoHa), s(i.resultadoHa), s(i.rendimiento), s(i.costoTn), s(i.margen)]).toEqual(["900000", "51000", "849000", "3", "17000", "94.33"]);
    // Punto de equilibrio: rinde 51.000 / 300.000 = 0,17 t/ha; precio 5.100.000 / 300 = 17.000 $/t
    expect([s(i.rindeEquilibrio), s(i.precioEquilibrio)]).toEqual(["0.17", "17000"]);
    expect(i.precioVenta).toBeNull(); // nada vendido con precio fijado → «no disponible»
  });

  it("2) varios cultivos: cada uno con lo suyo y el total es la suma", async () => {
    const b = await base();
    const { ls } = await campo("A", [60, 40]);
    const s1 = await sembrar(b, ls[0].id, b.soja.id, "60"), s2 = await sembrar(b, ls[1].id, b.maiz.id, "40");
    await labor(b, s1, "1000000"); await labor(b, s2, "3000000");
    await cosechar(s1.id, "2027-04-01", "180"); await cosechar(s2.id, "2027-04-01", "400");
    const r = await resultado();
    const gs = agrupar(imputarACultivos(r.filas, r.produccion, r.tabla), r.produccion, "cultivo");
    const soja = porNombre(gs, "Soja"), maiz = porNombre(gs, "Maíz");
    // Soja 180 × 300.000 = 54.000.000 − 1.000.000 · Maíz 400 × 200.000 = 80.000.000 − 3.000.000
    expect([s(soja.ingresos.ars), s(soja.resultado.ars), s(maiz.ingresos.ars), s(maiz.resultado.ars)]).toEqual(["54000000", "53000000", "80000000", "77000000"]);
    expect([s(indicadores(soja, "ARS").rendimiento), s(indicadores(maiz, "ARS").rendimiento)]).toEqual(["3", "10"]);
    expect(s(empresa(r).resultado.ars)).toBe("130000000");
  });

  it("3) y 4) varios lotes: el costo directo queda solo en su lote", async () => {
    const b = await base();
    const { ls } = await campo("A", [50, 50]);
    const s1 = await sembrar(b, ls[0].id, b.soja.id, "50"), s2 = await sembrar(b, ls[1].id, b.soja.id, "50");
    await labor(b, s1, "2000000"); // solo el lote 1
    await cosechar(s1.id, "2027-04-01", "150"); await cosechar(s2.id, "2027-04-01", "175");
    const r = await resultado();
    const gs = agrupar(imputarACultivos(r.filas, r.produccion, r.tabla), r.produccion, "lote");
    const l1 = gs.find((g) => g.siembraId === s1.id)!, l2 = gs.find((g) => g.siembraId === s2.id)!;
    expect([s(l1.directos.ars), s(l2.directos.ars)]).toEqual(["2000000", "0"]);
    expect([s(l1.ingresos.ars), s(l2.ingresos.ars)]).toEqual(["45000000", "52500000"]);
    expect([s(indicadores(l1, "ARS").rendimiento), s(indicadores(l2, "ARS").rendimiento)]).toEqual(["3", "3.5"]);
    // La suma de los lotes es el campo
    const campoA = agrupar(r.filas, r.produccion, "campo")[0];
    expect(s(l1.resultado.ars.add(l2.resultado.ars))).toBe(s(campoA.resultado.ars));
  });

  it("5) costo compartido: según el criterio de cada gasto, sin perder ni sumar un centavo", async () => {
    const b = await base();
    const A = await campo("A", [100]), B2 = await campo("B", [30, 20], undefined);
    const C = await campo("C", [10]);
    await sembrar(b, A.ls[0].id, b.soja.id, "100");
    await sembrar(b, B2.ls[0].id, b.soja.id, "30"); await sembrar(b, B2.ls[1].id, b.maiz.id, "20");
    await sembrar(b, C.ls[0].id, b.soja.id, "10");
    await prisma.campo.update({ where: { id: C.c.id }, data: { superficieTotal: "40" } }); // 10 sembradas de 40
    const g = (rubro: string, importe: string, criterio: string, repartoManual?: object) => ({ ciclo: CICLO, fecha: f("2026-12-31"), rubro, descripcion: `${rubro} ${criterio}`, importe, criterio, ...(repartoManual ? { repartoManual } : {}) });
    await prisma.gastoAgroCiclo.createMany({ data: [
      g("MANO_DE_OBRA", "1000000", "HA_SEMBRADAS"), // 100 / 50 / 10 de 160 ha
      g("IMPUESTOS", "900000", "HA_TOTALES"), // 100 / 50 / 40 de 190 ha
      g("ADMINISTRACION", "400000", "LOTES"), // 1 / 2 / 1 lotes
      g("LUZ", "500000", "MANUAL", { [A.c.id]: 60, [B2.c.id]: 30 }), // 10 % queda sin imputar
      g("SEGUROS", "70000", "SIN_REPARTIR"),
    ] });
    const e = await estadoAgricola(CICLO);
    const de = (n: string) => e.campos.find((c) => c.campo === n)!;
    expect([s(de("A").lineas.manoObra.ars), s(de("B").lineas.manoObra.ars), s(de("C").lineas.manoObra.ars)]).toEqual(["625000", "312500", "62500"]);
    expect([s(de("A").lineas.impuestos.ars), s(de("B").lineas.impuestos.ars), s(de("C").lineas.impuestos.ars)]).toEqual(["473684.21", "236842.11", "189473.68"]);
    expect([s(de("A").lineas.administracion.ars), s(de("B").lineas.administracion.ars), s(de("C").lineas.administracion.ars)]).toEqual(["100000", "200000", "100000"]);
    expect([s(de("A").lineas.luz.ars), s(de("B").lineas.luz.ars), s(de("C").lineas.luz.ars)]).toEqual(["300000", "150000", "0"]);
    expect([s(e.sinImputar.lineas.luz.ars), s(e.sinImputar.lineas.segurosGenerales.ars)]).toEqual(["50000", "70000"]);
    // Cada gasto suma exactamente su importe original (campos + sin imputar)
    for (const [k, total] of [["manoObra", "1000000"], ["impuestos", "900000"], ["administracion", "400000"], ["luz", "500000"], ["segurosGenerales", "70000"]] as const) expect(s(e.total.lineas[k].ars)).toBe(total);
    // La parte conserva el importe original y cómo se repartió
    expect(de("C").lineas.impuestos.items[0]).toMatchObject({ reparto: expect.stringMatching(/ha totales/) });
    expect(s(de("C").lineas.impuestos.items[0].original)).toBe("900000");
    // Dentro del campo B, por cultivo: la mano de obra se reparte 30 / 20 ha y suma exacto
    const r = await resultado();
    const imp = imputarACultivos(r.filas, r.produccion, r.tabla).filter((x) => x.campo === "B" && x.linea === "manoObra");
    expect(imp.map((x) => s(x.ars))).toEqual(["187500", "125000"]);
    // repartir(): 100 en 3 partes iguales → 33,33 + 33,33 + 33,34
    expect(repartir(new Decimal(100), [1, 1, 1].map((p, i) => ({ clave: i, peso: new Decimal(p) }))).map((x) => s(x.importe))).toEqual(["33.33", "33.33", "33.34"]);
  });

  it("6) arrendamiento repartido: lo de cada lote al lote, las ha sin usar se reparten entre los cultivos", async () => {
    const b = await base();
    const { ls } = await campo("A", [50, 30, 20], "1000"); // 100 ha × 1.000 = 100.000
    const s1 = await sembrar(b, ls[0].id, b.soja.id, "50"), s2 = await sembrar(b, ls[1].id, b.maiz.id, "30");
    const r = await resultado();
    const campoA = agrupar(r.filas, r.produccion, "campo")[0];
    expect(s(campoA.lineas.arrendamiento.ars)).toBe("100000");
    const gs = agrupar(imputarACultivos(r.filas, r.produccion, r.tabla), r.produccion, "lote");
    const l1 = gs.find((g) => g.siembraId === s1.id)!, l2 = gs.find((g) => g.siembraId === s2.id)!;
    // 50.000 + 20.000 × 50/80 = 62.500 · 30.000 + 20.000 × 30/80 = 37.500
    expect([s(l1.lineas.arrendamiento.ars), s(l2.lineas.arrendamiento.ars)]).toEqual(["62500", "37500"]);
    expect(gs.reduce((a, g) => a.add(g.lineas.arrendamiento.ars), new Decimal(0)).toString()).toBe("100000");
  });

  it("7) producción sin ventas: valuada a la cotización del día de la cosecha, todo pendiente de venta", async () => {
    const b = await base();
    const { ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await cosechar(si.id, "2027-04-20", "250");
    const r = await resultado();
    const g = empresa(r);
    expect([s(g.partes.SIN_CONTRATO.tn), s(g.partes.SIN_CONTRATO.valor.ars), s(g.partes.VENDIDO.tn)]).toEqual(["250", "77500000", "0"]); // 250 × 310.000
    expect(r.produccion[0].partes[0].origenPrecio).toMatch(/cotización del 20\/04\/2027/);
    const i = indicadores(g, "ARS");
    expect([s(i.tnSinVender), i.precioVenta]).toEqual(["250", null]);
  });

  it("8) y 9) parcialmente y totalmente vendido: lo fijado a su precio, el resto a cotización; sin duplicar el ingreso", async () => {
    const b = await base();
    const A = await campo("A", [100]), Bc = await campo("B", [100]);
    const sA = await sembrar(b, A.ls[0].id, b.soja.id, "100"), sB = await sembrar(b, Bc.ls[0].id, b.maiz.id, "100");
    await contrato(b, "S-1", "100", [{ fecha: "2027-03-10", tn: "100", precio: "350000" }]); // soja: 100 de 300 t vendidas
    await contrato(b, "M-1", "500", [{ fecha: "2027-03-10", tn: "500", precio: "220000" }], b.pMaiz.id); // maíz: todo vendido
    await cosechar(sA.id, "2027-04-01", "300"); await cosechar(sB.id, "2027-04-01", "500");
    const r = await resultado();
    const gs = agrupar(r.filas, r.produccion, "cultivo");
    const soja = porNombre(gs, "Soja"), maiz = porNombre(gs, "Maíz");
    // Soja: 100 × 350.000 + 200 × 300.000 = 95.000.000 (ingreso = valor de la producción, una sola vez). La cosecha se
    // guarda con el precio promedio redondeado a centavos (316.666,67 × 300 = 95.000.001): el peso de redondeo va a la última parte
    expect([s(soja.ingresos.ars), s(soja.partes.VENDIDO.tn), s(soja.partes.SIN_CONTRATO.tn), s(soja.valorProduccion.ars)]).toEqual(["95000001", "100", "200", "95000001"]);
    const cs = comercializacion(soja, r.produccion.filter((p) => p.siembra.cultivo === "Soja"), "ARS");
    expect([s(cs.ingresosVenta.ars), s(cs.precioPonderado), s(cs.diferenciaCotizacion), s(cs.pendienteValor.ars)]).toEqual(["35000000", "350000", "5000000", "60000001"]);
    // Maíz: todo vendido, nada pendiente
    expect([s(maiz.partes.VENDIDO.tn), s(indicadores(maiz, "ARS").tnSinVender), s(maiz.ingresos.ars)]).toEqual(["500", "0", "110000000"]);
  });

  it("10) ventas en distintas fechas y precios: precio ponderado y cada cosecha con su cotización", async () => {
    const b = await base();
    const { ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await contrato(b, "S-2", "150", [{ fecha: "2027-03-05", tn: "100", precio: "320000" }, { fecha: "2027-05-05", tn: "50", precio: "360000" }]);
    await cosechar(si.id, "2027-04-01", "100"); await cosechar(si.id, "2027-04-20", "100");
    const r = await resultado();
    const g = empresa(r);
    // 1ª cosecha: 100 a 320.000; 2ª: 50 a 360.000 + 50 sin contrato a 310.000 → 32 M + 18 M + 15,5 M
    expect(s(g.ingresos.ars)).toBe("65500000");
    expect(s(indicadores(g, "ARS").precioVenta)).toBe("333333.33"); // (32 M + 18 M) / 150
    expect(r.produccion[0].partes.map((p) => [p.estado, s(p.tn), s(p.precioTn)])).toEqual([["VENDIDO", "100", "320000"], ["VENDIDO", "50", "360000"], ["SIN_CONTRATO", "50", "310000"]]);
  });

  it("11) pagado en otro período que el devengado: el pago no cambia el resultado", async () => {
    const b = await base();
    const ant = await prisma.campania.create({ data: { nombre: "2025/2026", ciclo: "2025/2026" } });
    const { c, ls } = await campo("A", [100], "1000");
    await sembrar(b, ls[0].id, b.soja.id, "100", ant);
    // Sueldos devengados en marzo de 2026 (campaña 2025/2026)
    await prisma.gastoAgroCiclo.create({ data: { ciclo: "2025/2026", fecha: f("2026-03-31"), rubro: "MANO_DE_OBRA", campoId: c.id, descripcion: "Sueldos marzo", importe: "800000" } });
    const antes = empresa(await resultado(["2025/2026"]));
    const nuevaAntes = await resultado([CICLO]);
    // El arrendamiento de 2025/2026 se paga recién en noviembre de 2026 (ya en el período de la campaña siguiente)
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: f("2026-11-20"), valor: "1000", fuente: "MANUAL" } });
    const pago = await registrarPagoArrendamiento({ campoId: c.id, ciclo: "2025/2026", fecha: "2026-11-20", cantidad: "100000" }, await adminId());
    expect(pago).toMatchObject({ ok: true });
    const despues = empresa(await resultado(["2025/2026"]));
    // − 100.000 de arrendamiento (100 ha × 1.000) − 800.000 de sueldos, antes y después de pagar
    expect([s(antes.resultado.ars), s(despues.resultado.ars), s(despues.lineas.arrendamiento.ars)]).toEqual(["-900000", "-900000", "100000"]);
    // y la campaña en la que cayó el pago no recibe nada de ese pago
    expect((await resultado([CICLO])).filas.length).toBe(nuevaAntes.filas.length);
  });

  it("12) campo sin producción pero con costos: entra en la empresa, sin indicadores por ha", async () => {
    const b = await base();
    const A = await campo("A", [100]);
    const vacio = await campo("Monte", [80], "500"); // arrendado, sin sembrar: 80 × 500 = 40.000
    const si = await sembrar(b, A.ls[0].id, b.soja.id, "100");
    await cosechar(si.id, "2027-04-01", "100");
    await prisma.gastoAgroCiclo.create({ data: { ciclo: CICLO, fecha: f("2027-01-10"), rubro: "MANTENIMIENTO", campoId: vacio.c.id, descripcion: "Alambrado", importe: "60000" } });
    const r = await resultado();
    const m = porNombre(agrupar(r.filas, r.produccion, "campo"), "Monte");
    expect([s(m.lineas.arrendamiento.ars), s(m.lineas.mantenimiento.ars), s(m.resultado.ars), s(m.ha)]).toEqual(["40000", "60000", "-100000", "0"]);
    const i = indicadores(m, "ARS");
    expect([i.resultadoHa, i.rendimiento, i.costoTn]).toEqual([null, null, null]); // «no disponible»
    // Por cultivo queda como «Sin cultivo» y el total de la empresa lo incluye
    const gs = agrupar(imputarACultivos(r.filas, r.produccion, r.tabla), r.produccion, "cultivo");
    expect(s(porNombre(gs, "Sin cultivo").resultado.ars)).toBe("-100000");
    expect(s(empresa(r).resultado.ars)).toBe(s(new Decimal(30000000).sub(100000)));
  });

  it("13) dos campañas comparadas: cada una con su resultado; el período suma las dos", async () => {
    const b = await base();
    const ant = await prisma.campania.create({ data: { nombre: "2025/2026", ciclo: "2025/2026" } });
    await prisma.cotizacion.create({ data: { tipo: "SOJA", fecha: f("2026-04-01"), valor: "250000", fuente: "MANUAL" } });
    const { ls } = await campo("A", [100]);
    const s1 = await sembrar(b, ls[0].id, b.soja.id, "100", ant), s2 = await sembrar(b, ls[0].id, b.soja.id, "100");
    await labor(b, s1, "4000000", "2025-11-10"); await labor(b, s2, "5000000");
    await cosechar(s1.id, "2026-04-01", "280"); await cosechar(s2.id, "2027-04-01", "320");
    const r = await resultado(["2025/2026", CICLO]);
    const gs = agrupar(r.filas, r.produccion, "ciclo");
    const a = gs.find((g) => g.clave === "2025/2026")!, n = gs.find((g) => g.clave === CICLO)!;
    // 2025/26: 280 × 250.000 − 4 M = 66 M · 2026/27: 320 × 300.000 − 5 M = 91 M
    expect([s(a.resultado.ars), s(n.resultado.ars), s(indicadores(a, "ARS").rendimiento), s(indicadores(n, "ARS").rendimiento)]).toEqual(["66000000", "91000000", "2.8", "3.2"]);
    expect(s(empresa(r).resultado.ars)).toBe("157000000");
  });

  it("14) varios campos consolidados sin duplicar: fletes, gastos del comprador y gastos compartidos una sola vez", async () => {
    const b = await base();
    const A = await campo("A", [100], "1000"), Bc = await campo("B", [100]);
    const sA = await sembrar(b, A.ls[0].id, b.soja.id, "100"), sB = await sembrar(b, Bc.ls[0].id, b.soja.id, "100");
    await labor(b, sA, "1000000"); await labor(b, sB, "2000000");
    const k = await contrato(b, "S-3", "400", [{ fecha: "2027-03-10", tn: "400", precio: "330000" }]);
    const cA = await cosechar(sA.id, "2027-04-01", "300"), cB = await cosechar(sB.id, "2027-04-01", "100");
    // Gastos del comprador: 400.000 → por las t de cada cosecha en el contrato: 300 / 100
    await prisma.liquidacionContrato.create({ data: { contratoId: k.id, fecha: f("2027-05-02"), numero: "L-1", gastos: { create: [{ concepto: "SECADA", importe: "300000" }, { concepto: "COMISION", importe: "100000" }] } } });
    // Flete propio de la cosecha de A a la tarifa (900.000) y uno contratado de B (fletero 250.000 + 10.000 de peaje)
    const cli = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    const o = await prisma.lugar.create({ data: { nombre: "Campo A" } }), dst = await prisma.lugar.create({ data: { nombre: "Puerto" } });
    await prisma.viaje.create({ data: { fecha: f("2027-04-02"), clienteId: cli.id, origenId: o.id, destinoId: dst.id, estado: "FINALIZADO", toneladas: "30", importe: "900000", cosechaId: cA.id, mercaderiaPropia: true, movimientoInterno: true } as never });
    const vB = await prisma.viaje.create({ data: { fecha: f("2027-04-03"), clienteId: cli.id, origenId: o.id, destinoId: dst.id, estado: "FINALIZADO", toneladas: "30", importe: "800000", tipoTransporte: "CONTRATADO", fleteroImporte: "250000", cosechaId: cB.id, mercaderiaPropia: true } as never });
    await prisma.gastoViaje.create({ data: { viajeId: vB.id, fecha: f("2027-04-03"), tipo: "PEAJE", importe: "10000" } as never });
    await prisma.viaje.create({ data: { fecha: f("2027-04-04"), clienteId: cli.id, origenId: o.id, destinoId: dst.id, estado: "CANCELADO", importe: "999999", cosechaId: cA.id } as never }); // cancelado: no cuenta
    await prisma.gastoAgroCiclo.create({ data: { ciclo: CICLO, fecha: f("2026-12-31"), rubro: "MANO_DE_OBRA", descripcion: "Sueldos", importe: "2000000" } });
    const r = await resultado();
    const gs = agrupar(r.filas, r.produccion, "campo");
    const a = porNombre(gs, "A"), bb = porNombre(gs, "B"), e = empresa(r);
    expect([s(a.lineas.comercializacion.ars), s(bb.lineas.comercializacion.ars), s(e.lineas.comercializacion.ars)]).toEqual(["300000", "100000", "400000"]);
    expect([s(a.lineas.flete.ars), s(bb.lineas.flete.ars), s(e.lineas.flete.ars)]).toEqual(["900000", "260000", "1160000"]);
    expect([s(a.lineas.manoObra.ars), s(bb.lineas.manoObra.ars), s(e.lineas.manoObra.ars)]).toEqual(["1000000", "1000000", "2000000"]);
    // Ingresos: 400 t × 330.000 = 132 M (vendido todo, una sola vez)
    expect(s(e.ingresos.ars)).toBe("132000000");
    // La empresa es exactamente la suma de los campos (no hay nada sin imputar)
    for (const k2 of ["ingresos", "directos", "indirectos", "resultado"] as const) expect(s(e[k2].ars)).toBe(s(a[k2].ars.add(bb[k2].ars)));
    // 132 M − (1 M + 2 M + 0,4 M + 1,16 M) − (100.000 arrendamiento + 2 M) = 125.340.000
    expect(s(e.resultado.ars)).toBe("125340000");
    // Por cultivo / lote, filtrado por campo, da lo mismo que por campo
    const imp = imputarACultivos(r.filas, r.produccion, r.tabla);
    const soloA = filtrar(imp, r.produccion, { campoId: A.c.id });
    expect(s(agrupar(soloA.filas, soloA.produccion, "empresa")[0].resultado.ars)).toBe(s(a.resultado.ars));
  });

  it("cierre de campaña: guarda el resultado; lo cargado después queda como ajuste posterior; reabrir pide motivo", async () => {
    const b = await base();
    const { c, ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await cosechar(si.id, "2027-04-01", "100");
    await valorizarCosechas();
    const u = await adminId();
    expect((await cerrarCampania(CICLO, "Cierre anual", u)).ok).toBe(true);
    expect(await campaniaCerrada(CICLO)).toBe(true);
    expect((await cerrarCampania(CICLO, "", u)).ok).toBe(false);
    const k = await prisma.cierreAgricola.findUniqueOrThrow({ where: { ciclo: CICLO } });
    // FB-385: el cierre toma el ingreso aplicado a contratos (acá no hay contratos: la cosecha a cotización no suma)
    expect((k.resumen as { resultado: string }).resultado).toBe("0");
    // Una labor cargada tarde: el cierre no cambia, se ve como diferencia
    await labor(b, si, "700000");
    const r = await cargarResultadoAgricola({ ciclos: [CICLO], ingreso: "contratos" });
    const { ajustesPosteriores } = await import("@/lib/agro/resultadoAgricola");
    const a = ajustesPosteriores(k.resumen as never, agrupar(r.filas, r.produccion, "empresa")[0]);
    expect([s(a.resultadoAlCierre), s(a.resultadoActual), s(a.diferencia)]).toEqual(["0", "-700000", "-700000"]);
    expect(a.difs.map((x) => x.linea)).toEqual(["laborSiembra"]);
    expect((await reabrirCampania(CICLO, "", u)).ok).toBe(false);
    expect((await reabrirCampania(CICLO, "Faltaba una labor", u)).ok).toBe(true);
    expect(await campaniaCerrada(CICLO)).toBe(false);
    expect(await prisma.auditoria.count({ where: { modulo: "resultado_agricola" } })).toBe(2);
    void c;
  });
});

describe("FB-279: flete de ingresos y egresos de planta en los costos directos", () => {
  it("suma el viaje del ingreso a planta (a su siembra) y el flete del egreso (repartido por t cosechadas)", async () => {
    const b = await base();
    const A = await campo("A", [100]), B = await campo("B", [100]);
    const sA = await sembrar(b, A.ls[0].id, b.soja.id, "100"), sB = await sembrar(b, B.ls[0].id, b.soja.id, "100");
    await cosechar(sA.id, "2027-04-01", "300"); await cosechar(sB.id, "2027-04-01", "100");
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    const o = await prisma.lugar.create({ data: { nombre: "Campo A" } }), pl = await prisma.lugar.create({ data: { nombre: "Planta" } });
    // Viaje a planta (sin cosecha cargada en el viaje) ligado al ingreso a planta del campo A
    const v = await prisma.viaje.create({ data: { fecha: f("2027-04-02"), clienteId: cf.id, origenId: o.id, destinoId: pl.id, estado: "FINALIZADO", toneladas: "30", importe: "500000", movimientoInterno: true } as never });
    await prisma.ingresoPlanta.create({ data: { fecha: f("2027-04-02"), productoId: b.pSoja.id, productorId: cf.id, operacion: "PROPIO", campoId: A.c.id, loteId: A.ls[0].id, campaniaId: b.camp.id, viajeId: v.id, kgSinMerma: 30000, kgConMerma: 30000 } as never });
    // Egreso de planta propio con flete $ 800.000 neto + 40.000 otros (+ IVA, que no cuenta)
    await prisma.egresoPlanta.create({ data: { fecha: f("2027-05-10"), productoId: b.pSoja.id, titularId: cf.id, kgNetos: 30000, netoFlete: "800000", ivaFlete: "168000", otrosFlete: "40000", totalFlete: "1008000" } as never });
    const e = await estadoAgricola(CICLO);
    const de = (n: string) => e.campos.find((c) => c.campo === n)!;
    // A: viaje 500.000 + egreso 840.000 × 300/400 = 630.000 · B: 840.000 × 100/400 = 210.000
    expect([s(de("A").lineas.flete.ars), s(de("B").lineas.flete.ars), s(e.total.lineas.flete.ars)]).toEqual(["1130000", "210000", "1340000"]);
    expect(de("A").lineas.flete.items.find((i) => /egreso/.test(i.detalle))?.reparto).toMatch(/t cosechadas/);
    expect(de("A").lineas.flete.items.find((i) => /ingreso a planta/.test(i.detalle))?.siembraId).toBe(sA.id);
  });
});

describe("FB-433: servicios del comprador de las CTG sin aplicar a un contrato", () => {
  it("se reparten entre las siembras del cereal (por t cosechadas) en «Servicios del comprador»", async () => {
    const b = await base();
    const A = await campo("A", [100]), B = await campo("B", [100]);
    const sA = await sembrar(b, A.ls[0].id, b.soja.id, "100"), sB = await sembrar(b, B.ls[0].id, b.soja.id, "100");
    await cosechar(sA.id, "2027-04-01", "300"); await cosechar(sB.id, "2027-04-01", "100");
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    const eg = await prisma.egresoPlanta.create({ data: { fecha: f("2027-05-10"), productoId: b.pSoja.id, titularId: cf.id, kgNetos: 30000, ctg: "10100099" } as never });
    // $ 400.000 de flete largo y US$ 100 de secada con su factura a $ 1.500
    await prisma.servicioEgreso.createMany({ data: [
      { egresoId: eg.id, concepto: "FLETE", calculo: "TN_MERMA", precio: "40000", moneda: "ARS", cantidad: "10", importe: "400000" },
      { egresoId: eg.id, concepto: "SECADA", calculo: "SECADA", precio: "10", moneda: "USD", cantidad: "10", importe: "100", factura: "F-1", cotizacion: "1500" },
    ] });
    const e = await estadoAgricola(CICLO);
    const de = (n: string) => e.campos.find((c) => c.campo === n)!;
    // 550.000 × 300/400 y × 100/400
    expect([s(de("A").lineas.comercializacion.ars), s(de("B").lineas.comercializacion.ars)]).toEqual(["412500", "137500"]);
    expect(de("A").lineas.comercializacion.items[0].detalle).toMatch(/sin aplicar a un contrato/);
  });
});

describe("FB-280: el ingreso sale de la liquidación; si no, de lo entregado a contratos", () => {
  it("lo liquidado a su precio, después lo entregado valorizado con las fijaciones, el resto como antes", async () => {
    const b = await base();
    const { ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: f("2027-05-01"), valor: "1000", fuente: "MANUAL" } });
    const k = await contrato(b, "S-9", "200", [{ fecha: "2027-03-10", tn: "200", precio: "350000" }]);
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    // 150 t netas salen de la planta al contrato (egreso propio con su N°); el comprador aplica 140 t
    await prisma.egresoPlanta.create({ data: { fecha: f("2027-04-20"), productoId: b.pSoja.id, titularId: cf.id, kgNetos: 150000, kgAplicados: 140000, contrato: "S-9" } as never });
    await (await import("@/lib/planta/contratos")).fijarAplicacionesAutomaticas(null); // FB-289: queda aplicado a S-9
    await cosechar(si.id, "2027-04-01", "300");
    // Liquidación: 100 t a US$ 320 (dólar divisa del día: 1.000) = $ 32.000.000
    const { guardarLiquidacion } = await import("@/lib/planta/contratos");
    expect(await guardarLiquidacion(k.id, { fecha: "2027-05-02", numero: "L-9", toneladas: "100", precioTn: "320", monedaPrecio: "USD" }, await adminId())).toMatchObject({ ok: true });
    const r = await resultado();
    const p = r.produccion[0].partes;
    // FB-281: el ingreso son los kg APLICADOS × precio. La cosecha consume las t netas que salieron de la planta (150 por
    // 140 aplicadas): lo liquidado = 100 aplicadas = 107,14 t netas, que valen 100 × 320.000 = 32 M; lo entregado con
    // precio que falta liquidar = 40 aplicadas = 42,86 t netas, que valen 40 × 350.000 = 14 M; el resto, como antes
    expect(p.map((x) => [x.estado, s(x.tn)])).toEqual([["VENDIDO", "107.14"], ["VENDIDO", "42.86"], ["VENDIDO", "50"], ["SIN_CONTRATO", "100"]]);
    expect([s(p[0].valor.ars), s(p[1].valor.ars)]).toEqual(["32000000", "14000000"]);
    expect(p[0].origenPrecio).toMatch(/Liquidación del contrato S-9/);
    expect(p[1].origenPrecio).toMatch(/Entregado al contrato S-9/);
    // 32 M + 14 M + 17,5 M + 30 M (la cosecha guarda el precio promedio a centavos)
    expect(s(empresa(r).ingresos.ars)).toBe(s(new Decimal(93500000).div(300).toDecimalPlaces(2).mul(300)));
    // FB-396: con «contratos», el ingreso son las 140 t APLICADAS del egreso: 100 liquidadas a 320.000 + 40 al precio del contrato
    const rc = await cargarResultadoAgricola({ ciclos: [CICLO], ingreso: "contratos" });
    const ing = rc.filas.filter((x) => x.linea === "ingreso");
    expect(s(ing.reduce((a, x) => a.add(x.ars), new Decimal(0)))).toBe("46000000");
    expect(s(ing.reduce((a, x) => a.add(x.tn ?? 0), new Decimal(0)))).toBe("140");
    expect(ing[0].detalle).toMatch(/100 t contrato S-9 × \$ 320\.000 \(liquidado\) \+ 40 t contrato S-9 × \$ 350\.000 \(precio del contrato\)/);
  });
});

describe("FB-281: valorización parcial de la cosecha", () => {
  it("lo que tiene precio se valoriza aunque una parte no tenga cotización", async () => {
    const b = await base();
    const colzaP = await prisma.productoCarga.upsert({ where: { nombre: "Colza" }, update: { esCereal: true }, create: { nombre: "Colza", esCereal: true } });
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: { productoCargaId: colzaP.id }, create: { nombre: "Colza", productoCargaId: colzaP.id } });
    const { ls } = await campo("N", [100]);
    const si = await sembrar(b, ls[0].id, colza.id, "100");
    await contrato(b, "C-1", "30", [{ fecha: "2027-03-10", tn: "30", precio: "600000" }], colzaP.id); // 30 t fijadas; colza sin cotización
    await cosechar(si.id, "2027-04-01", "36.08");
    await valorizarCosechas();
    const k = await prisma.cosecha.findFirstOrThrow({ where: { siembraId: si.id } });
    expect([s(k.ingreso), s(k.precioTn)]).toEqual(["18000000", "600000"]);
    expect(k.precioDetalle).toMatch(/6,08 t sin precio/);
    const r = await cargarResultadoAgricola({ ciclos: [CICLO] });
    expect(r.produccion[0].partes.map((x) => [x.estado, s(x.tn)])).toEqual([["VENDIDO", "30"], ["SIN_PRECIO", "6.08"]]);
  });
});

describe("FB-385: ingreso por granos solo con lo aplicado a contratos", () => {
  it("con «contratos», lo que no está en un contrato no suma; con «producción», se valoriza a cotización", async () => {
    const b = await base();
    const { ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await cosechar(si.id, "2027-04-01", "100");
    await valorizarCosechas();
    const prod = await cargarResultadoAgricola({ ciclos: [CICLO] });
    const cont = await cargarResultadoAgricola({ ciclos: [CICLO], ingreso: "contratos" });
    const ing = (r: typeof prod) => r.filas.filter((f) => f.linea === "ingreso");
    expect(s(ing(prod).reduce((a, f) => a.add(f.ars), new Decimal(0)))).toBe("30000000");
    expect(ing(cont)).toEqual([]); // sin contratos no hay ingreso
    expect(JSON.stringify(cont.avisos)).toMatch(/100 t sin egresos aplicados a contratos/);
  });
});

describe("FB-397: lo entregado sin liquidar suma al precio ponderado de los contratos", () => {
  it("con «contratos», las t aplicadas de los egresos sin liquidar van al ponderado", async () => {
    const b = await base();
    const { ls } = await campo("A", [100]);
    const si = await sembrar(b, ls[0].id, b.soja.id, "100");
    await contrato(b, "S-1", "200", [{ fecha: "2027-03-10", tn: "200", precio: "350000" }]);
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    // 105 t netas salen de la planta; el comprador aplica 100 t; todavía no se liquidó (no está aplicada a ningún contrato)
    await prisma.egresoPlanta.create({ data: { fecha: f("2027-04-20"), productoId: b.pSoja.id, titularId: cf.id, kgNetos: 105000, kgAplicados: 100000, contrato: "S-1" } as never });
    await cosechar(si.id, "2027-04-01", "300");
    await valorizarCosechas();
    const rc = await cargarResultadoAgricola({ ciclos: [CICLO], ingreso: "contratos" });
    const ing = rc.filas.filter((x) => x.linea === "ingreso");
    expect(s(ing.reduce((a, x) => a.add(x.ars), new Decimal(0)))).toBe("35000000");
    expect(s(ing.reduce((a, x) => a.add(x.tn ?? 0), new Decimal(0)))).toBe("100");
    expect(ing[0].detalle).toMatch(/100 t entregadas sin liquidar × \$ 350\.000 \(precio ponderado\)/);
  });
});
