import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { TablaCotizaciones, interpretarDolar, interpretarPizarra, valuar } from "@/lib/cotizaciones";
import { costosCampania, haFisicas, registrarPagoArrendamiento, repartirCosto, separarGanaderia } from "@/lib/agro/arrendamiento";
import { confirmarImportacionCamposNuevos, confirmarImportacionLotes, prepararImportacionCamposNuevos, prepararImportacionLotes } from "@/lib/agro/importarCamposLotes";
import { limpiar, adminId } from "./helpers";

const f = (s: string) => new Date(`${s}T00:00:00Z`);
const D = (v: Decimal.Value) => new Decimal(v);

describe("FB-080: cotizaciones y conversión", () => {
  const tabla = new TablaCotizaciones([
    { tipo: "DOLAR", fecha: f("2026-10-08"), valor: "1400" },
    { tipo: "DOLAR", fecha: f("2026-10-09"), valor: "1420" }, // viernes
    { tipo: "SOJA", fecha: f("2026-10-09"), valor: "320000" },
  ]);

  it("un domingo toma la cotización del último día hábil (viernes 09/10)", () => {
    expect(tabla.al("DOLAR", f("2026-10-11"))).toMatchObject({ fecha: f("2026-10-09") });
    expect(tabla.al("DOLAR", f("2026-10-11"))!.valor.toString()).toBe("1420");
    expect(tabla.al("DOLAR", f("2026-10-01"))).toBeNull();
    expect(tabla.exacta("DOLAR", f("2026-10-30"))).toHaveProperty("error"); // más de 10 días sin cotización
  });

  it("valúa monto en USD, en pesos y quintales de grano con la pizarra del día", () => {
    const usd = valuar({ forma: "MONTO_HA", cantidad: "100", moneda: "USD" }, f("2026-10-11"), tabla, true);
    expect("error" in usd ? usd.error : usd.importeArs.toString()).toBe("142000");
    const ars = valuar({ forma: "MONTO_HA", cantidad: "142000", moneda: "ARS" }, f("2026-10-09"), tabla, true);
    expect("error" in ars ? ars.error : ars.importeUsd.toString()).toBe("100");
    // 12 qq = 1,2 t × $320.000 = $384.000
    const qq = valuar({ forma: "GRANO_HA", cantidad: "12", grano: "SOJA" }, f("2026-10-10"), tabla, true);
    expect("error" in qq ? qq.error : [qq.importeArs.toString(), qq.precioUnitario!.toString()]).toEqual(["384000", "320000"]);
    expect(valuar({ forma: "GRANO_HA", cantidad: "12", grano: "MAIZ" }, f("2026-10-10"), tabla, true)).toHaveProperty("error");
  });

  it("interpreta el histórico del dólar y la página de la pizarra", () => {
    const d = interpretarDolar([{ casa: "oficial", compra: 1380, venta: 1420, fecha: "2026-10-09" }, { casa: "oficial", compra: 1, venta: 2, fecha: "2019-01-02" }, { fecha: "x" }]);
    expect(d).toHaveLength(1);
    expect(d[0].valor.toString()).toBe("1420");
    const html = `<h2>Precios Pizarra</h2><p>Fecha: 09/10/2026</p><table><tr><td>Trigo</td><td>$ 215.000,00</td></tr><tr><td>Maíz</td><td>$ 198.500,50</td></tr><tr><td>Girasol</td><td>S/C</td></tr><tr><td>Soja</td><td>$ 320.000,00</td></tr><tr><td>Sorgo</td><td>$ 170.000,00</td></tr></table>`;
    const p = interpretarPizarra(html);
    expect(p.fecha).toEqual(f("2026-10-09"));
    expect(Object.fromEntries(Object.entries(p.precios).map(([k, v]) => [k, v!.toString()]))).toEqual({ TRIGO: "215000", MAIZ: "198500.5", SOJA: "320000", SORGO: "170000" });
  });
});

describe("FB-080: reparto automático del costo del campo", () => {
  it("500 ha, 100 de sorgo y 300 de trigo: 25 % y 75 % del costo; las 100 ha sin usar se reparten", () => {
    const r = repartirCosto({ ars: D(1000000), usd: D(700) }, D(500), [
      { loteId: 1, lote: "1", superficie: D(100), usos: [{ clave: "a", tipo: "CULTIVO", siembraId: 1, usoId: null, etiqueta: "Sorgo", ha: D(100) }] },
      { loteId: 2, lote: "2", superficie: D(300), usos: [{ clave: "b", tipo: "CULTIVO", siembraId: 2, usoId: null, etiqueta: "Trigo", ha: D(300) }] },
      { loteId: 3, lote: "3", superficie: D(100), usos: [] },
    ]);
    expect(r.haUsadas.toString()).toBe("400");
    expect(r.haSinUsar.toString()).toBe("100");
    expect(r.lotes.map((l) => [l.pct.toString(), l.costo.ars.toString(), l.costo.usd!.toString()])).toEqual([["25", "250000", "175"], ["75", "750000", "525"]]);
    expect(r.costoSinUso.ars.toString()).toBe("200000"); // lo que costaron las ha sin usar (ya repartido)
  });

  it("dos cosechas en el mismo lote (trigo y después soja) usan la misma tierra: el lote cuenta una vez", () => {
    expect(haFisicas(D(150), [D(150), D(150)]).toString()).toBe("150");
    expect(haFisicas(null, [D(150), D(100)]).toString()).toBe("150");
    const r = repartirCosto({ ars: D(900), usd: null }, D(300), [
      { loteId: 1, lote: "1", superficie: D(150), usos: [{ clave: "t", tipo: "CULTIVO", siembraId: 1, usoId: null, etiqueta: "Trigo", ha: D(150) }, { clave: "s", tipo: "CULTIVO", siembraId: 2, usoId: null, etiqueta: "Soja", ha: D(150) }] },
      { loteId: 2, lote: "2", superficie: D(150), usos: [{ clave: "g", tipo: "GANADO", siembraId: null, usoId: 1, etiqueta: "Ganadería", ha: D(150) }] },
    ]);
    expect(r.lotes[0].costo.ars.toString()).toBe("450");
    expect(r.lotes[0].usos.map((u) => [u.costo.ars.toString(), u.pct.toString()])).toEqual([["225", "25"], ["225", "25"]]);
    expect(r.lotes[1].costo.ars.toString()).toBe("450");
    expect(r.lotes[0].costo.usd).toBeNull();
    // La ganadería se lleva aparte: su parte no entra en el costo agrícola
    const sep = separarGanaderia(r);
    expect([sep.agricola.costo.ars.toString(), sep.agricola.ha.toString(), sep.ganaderia.costo.ars.toString(), sep.ganaderia.ha.toString()]).toEqual(["450", "150", "450", "150"]);
  });
});

describe("FB-080: importación de campos y lotes por campaña, pagos y costos", () => {
  let actor = 0;
  beforeEach(async () => {
    await limpiar();
    await prisma.parametro.deleteMany({ where: { clave: "cotizaciones.ultima_actualizacion" } });
    // Evita que el registro de pagos intente salir a internet en las pruebas
    await prisma.parametro.create({ data: { clave: "cotizaciones.ultima_actualizacion", nombre: "x", valor: `${new Date().toISOString()} | Dólar: OK | Pizarra: OK` } });
    actor = await adminId();
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR", fecha: f("2026-07-10"), valor: "1300", fuente: "MANUAL" },
      { tipo: "SOJA", fecha: f("2026-07-10"), valor: "300000", fuente: "MANUAL" },
      { tipo: "DOLAR", fecha: f("2026-10-09"), valor: "1400", fuente: "MANUAL" },
      { tipo: "SOJA", fecha: f("2026-10-09"), valor: "320000", fuente: "MANUAL" },
    ] });
  });

  const campos = [
    "CAMPOS",
    "Campo;Ubicación;Propietario;Hectáreas totales;Tenencia;Inicio contrato;Vencimiento contrato;Forma del arrendamiento;Moneda;Valor por ha;Grano;Ingeniero agrónomo;Observaciones",
    "borrar esta fila (ejemplo);;;500;Alquilado;;;Grano por ha;;12;Soja;;",
    "La Esperanza;Venado Tuerto;Familia Rossi;500;Alquilado;01/07/2025;30/06/2028;Grano por ha;;10;Soja;Juan Pérez;",
    "San Jorge;Marcos Juárez;;300;Alquilado;;;Monto por ha;USD;250;;;",
    "El Propio;Rufino;;200;Propio;;;Monto por ha;Pesos;100.000;;;",
    "Mal;;;;Otro;;;Algo;;x;;;",
  ].join("\n");
  const lotes = [
    "Campaña;Campo;Lote;Hectáreas;Uso;Cultivo;Observaciones",
    "2026/2027;La Esperanza;1;100;Agricultura;Sorgo;",
    "2026/2027;La Esperanza;2;300;Agricultura;Trigo;",
    "2026/2027;San Jorge;A;150;Agricultura;Trigo;",
    "2026/2027;San Jorge;A;150;Agricultura;Soja;segunda",
    "2026/2027;San Jorge;B;100;Ganadería;;recría",
    "2026/2027;No Existe;1;10;Agricultura;Soja;",
  ].join("\n");

  it("importa campos con su arrendamiento y lotes por campaña; reimportar no duplica", async () => {
    const pc = await prepararImportacionCamposNuevos(leerCsv(campos));
    expect(pc.filas.map((x) => x.campo)).toEqual(["La Esperanza", "San Jorge", "El Propio", "Mal"]);
    expect(pc.filas[3].errores.join()).toMatch(/tenencia.*forma.*valor/s);
    expect(pc.filas[3].avisos.join()).toMatch(/faltan hectáreas totales/);
    const rc = await confirmarImportacionCamposNuevos(pc.filas.filter((x) => !x.errores.length), actor);
    expect(rc.ok && rc.r).toMatchObject({ creados: 3, actualizados: 0, agronomos: 1 });
    const esp = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" } });
    expect([esp.arrendamientoForma, esp.arrendamientoGrano, esp.arrendamientoValorHa?.toString(), esp.superficieTotal?.toString()]).toEqual(["GRANO_HA", "SOJA", "10", "500"]);
    expect((await prisma.campo.findFirstOrThrow({ where: { nombre: "El Propio" } })).arrendamientoValorHa?.toString()).toBe("100000");

    const pl = await prepararImportacionLotes(leerCsv(lotes));
    expect(pl.filas.at(-1)!.errores.join()).toMatch(/no existe/);
    const rl = await confirmarImportacionLotes(pl.filas.filter((x) => !x.errores.length), actor);
    expect(rl.ok && rl.r).toMatchObject({ lotes: 4, siembras: 4, ganado: 1 });
    // Reimportar: nada nuevo
    const rc2 = await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv(campos))).filas.filter((x) => !x.errores.length), actor);
    expect(rc2.ok && rc2.r).toMatchObject({ creados: 0, actualizados: 3 });
    const rl2 = await confirmarImportacionLotes((await prepararImportacionLotes(leerCsv(lotes))).filas.filter((x) => !x.errores.length), actor);
    expect(rl2.ok && rl2.r).toMatchObject({ lotes: 0, siembras: 0, ganado: 0, siembrasActualizadas: 0 });
    expect(await prisma.siembra.count()).toBe(4);
  });

  it("costo por campaña: pagos valuados al día del pago, lo pendiente a la última cotización y reparto por lote", async () => {
    await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv(campos))).filas.filter((x) => !x.errores.length), actor);
    await confirmarImportacionLotes((await prepararImportacionLotes(leerCsv(lotes))).filas.filter((x) => !x.errores.length), actor);
    const esp = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" } });
    // 500 ha × 10 qq = 5000 qq; se pagan 2000 qq el 12/07 (domingo → cotización del viernes 10/07)
    const p = await registrarPagoArrendamiento({ campoId: esp.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "2000" }, actor);
    expect(p.ok).toBe(true);
    const pago = await prisma.pagoArrendamiento.findFirstOrThrow();
    expect([pago.importeArs.toString(), pago.cotizacionDolar.toString(), pago.precioUnitario?.toString()]).toEqual(["60000000", "1300", "300000"]);
    // Un campo propio no tiene pagos
    const propio = await prisma.campo.findFirstOrThrow({ where: { nombre: "El Propio" } });
    expect(await registrarPagoArrendamiento({ campoId: propio.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "1" }, actor)).toMatchObject({ ok: false });

    const c = await costosCampania("2026/2027", { hoy: f("2026-10-11") });
    const e = c.campos.find((x) => x.campo === "La Esperanza")!;
    // Falta 3000 qq × $320.000/10 = $96.000.000 → total $156.000.000
    expect(e.costo.pagado.ars.toString()).toBe("60000000");
    expect(e.costo.pendiente.ars.toString()).toBe("96000000");
    expect(e.costo.total.ars.toString()).toBe("156000000");
    expect(e.reparto.lotes.map((l) => [l.lote, l.pct.toString(), l.costo.ars.toString()])).toEqual([["1", "25", "39000000"], ["2", "75", "117000000"]]);
    expect(e.reparto.haSinUsar.toString()).toBe("100");
    // San Jorge: 300 ha × USD 250 = USD 75.000; lote A (trigo + soja de segunda) y lote B (ganadería) 50 % cada uno
    const sj = c.campos.find((x) => x.campo === "San Jorge")!;
    expect(sj.costo.total.usd!.toString()).toBe("75000");
    expect(sj.reparto.lotes.map((l) => [l.lote, l.pct.toString(), l.usos.length])).toEqual([["A", "60", 2], ["B", "40", 1]]);
    // Campo propio: valor estimado 200 ha × $100.000
    expect(c.campos.find((x) => x.campo === "El Propio")!.costo).toMatchObject({ estimado: true });
    expect(c.campos.find((x) => x.campo === "El Propio")!.costo.total.ars.toString()).toBe("20000000");
  });

  it("FB-178: campo mixto: parte agrícola (qq de soja) y ganadera (USD) con sus ha y sus pagos", async () => {
    await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv(campos))).filas.filter((x) => !x.errores.length), actor);
    await confirmarImportacionLotes((await prepararImportacionLotes(leerCsv(lotes))).filas.filter((x) => !x.errores.length), actor);
    // San Jorge (300 ha): 200 ha agrícolas a 10 qq de soja y 100 ha ganaderas a USD 50
    const sj = await prisma.campo.findFirstOrThrow({ where: { nombre: "San Jorge" } });
    await prisma.campo.update({ where: { id: sj.id }, data: { arrendamientoForma: "GRANO_HA", arrendamientoGrano: "SOJA", arrendamientoMoneda: null, arrendamientoValorHa: "10", arrendamientoHa: "200", arrendamientoGanaderoForma: "MONTO_HA", arrendamientoGanaderoMoneda: "USD", arrendamientoGanaderoValorHa: "50", arrendamientoGanaderoHa: "100" } });
    // Pago ganadero: USD 2.000 el 12/07 (dólar 1300)
    expect(await registrarPagoArrendamiento({ campoId: sj.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "2000", parte: "GANADERO" }, actor)).toMatchObject({ ok: true });
    expect((await prisma.pagoArrendamiento.findFirstOrThrow()).parte).toBe("GANADERO");
    const c = await costosCampania("2026/2027", { hoy: f("2026-10-11") });
    const x = c.campos.find((k) => k.campo === "San Jorge")!;
    // Agrícola: 2000 qq × 32.000 = $64.000.000; ganadero: USD 5.000 → pagado 2.000 ($2.600.000) + 3.000 × 1400 ($4.200.000)
    expect(x.costo.agricola!.total.ars.toString()).toBe("64000000");
    expect([x.costo.ganadero!.pagado.usd.toString(), x.costo.ganadero!.total.ars.toString()]).toEqual(["2000", "6800000"]);
    expect(x.costo.total.ars.toString()).toBe("70800000");
    // La parte agrícola va entera al lote A (cultivos); la ganadera, al lote B (ganado)
    const sep = separarGanaderia(x.reparto);
    expect([sep.agricola.costo.ars.toString(), sep.ganaderia.costo.ars.toString()]).toEqual(["64000000", "6800000"]);
    expect(x.reparto.lotes.map((l) => [l.lote, l.costo.ars.toString()])).toEqual([["A", "64000000"], ["B", "6800000"]]);
    // Las 50 ha agrícolas sin usar (200 − 150) son de la parte agrícola
    expect(x.reparto.haSinUsar.toString()).toBe("50");
    // Un campo sin parte ganadera no acepta pagos ganaderos
    const esp = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" } });
    expect(await registrarPagoArrendamiento({ campoId: esp.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "1", parte: "GANADERO" }, actor)).toMatchObject({ ok: false });
  });
});
