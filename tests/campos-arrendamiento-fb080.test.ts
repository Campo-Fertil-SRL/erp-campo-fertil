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
    // FB-178: el arrendamiento de la planilla queda en un contrato «campo entero»
    const kEsp = await prisma.contratoArrendamiento.findFirstOrThrow({ where: { campoId: esp.id } });
    expect([kEsp.uso, kEsp.forma, kEsp.grano, kEsp.valorHa.toString(), kEsp.arrendador, esp.superficieTotal?.toString()]).toEqual(["TODOS", "GRANO_HA", "SOJA", "10", "Familia Rossi", "500"]);
    expect((await prisma.contratoArrendamiento.findFirstOrThrow({ where: { campo: { nombre: "El Propio" } } })).valorHa.toString()).toBe("100000");

    const pl = await prepararImportacionLotes(leerCsv(lotes));
    expect(pl.filas.at(-1)!.errores.join()).toMatch(/no existe/);
    const rl = await confirmarImportacionLotes(pl.filas.filter((x) => !x.errores.length), actor);
    expect(rl.ok && rl.r).toMatchObject({ lotes: 4, siembras: 4, ganado: 1 });
    // Reimportar: nada nuevo
    const rc2 = await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv(campos))).filas.filter((x) => !x.errores.length), actor);
    expect(rc2.ok && rc2.r).toMatchObject({ creados: 0, actualizados: 3 });
    expect(await prisma.contratoArrendamiento.count()).toBe(3); // reimportar no duplica contratos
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
    expect(e.costo.contratos[0].costo.pagado.ars.toString()).toBe("60000000");
    expect(e.costo.contratos[0].costo.pendiente.ars.toString()).toBe("96000000");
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

  it("FB-178/179: varios contratos por campo (arrendadores, usos, razones sociales), pagos por contrato y filtro", async () => {
    const { guardarContrato } = await import("@/lib/agro/contratos");
    await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv(campos))).filas.filter((x) => !x.errores.length), actor);
    await confirmarImportacionLotes((await prepararImportacionLotes(leerCsv(lotes))).filas.filter((x) => !x.errores.length), actor);
    const cf = (await prisma.razonSocial.findFirstOrThrow({ where: { predeterminada: true } })).id;
    const jn = (await prisma.razonSocial.upsert({ where: { nombre: "Otra razón social" }, update: { activo: true }, create: { nombre: "Otra razón social" } })).id;
    // San Jorge (300 ha; lote A con trigo + soja, lote B con ganado): se reemplaza su contrato por dos
    const sj = await prisma.campo.findFirstOrThrow({ where: { nombre: "San Jorge" }, include: { contratos: true } });
    await prisma.contratoArrendamiento.update({ where: { id: sj.contratos[0].id }, data: { activo: false } });
    // Agrícola a nombre de la predeterminada: 200 ha × 10 qq de soja; ganadero a nombre de la otra: 100 ha × USD 50
    const a = await guardarContrato(sj.id, { arrendador: "Pérez", uso: "AGRICOLA", hectareas: "200", forma: "GRANO_HA", grano: "SOJA", valorHa: "10" }, null, actor);
    expect(a.ok).toBe(true);
    // Sin ha con otro contrato: error; pasarse de las ha del campo: error
    expect(await guardarContrato(sj.id, { uso: "GANADERO", forma: "MONTO_HA", moneda: "USD", valorHa: "50" }, null, actor)).toMatchObject({ ok: false, errores: { hectareas: expect.stringMatching(/cargá las hectáreas/) } });
    expect(await guardarContrato(sj.id, { uso: "GANADERO", hectareas: "150", forma: "MONTO_HA", moneda: "USD", valorHa: "50" }, null, actor)).toMatchObject({ ok: false, errores: { hectareas: expect.stringMatching(/suman 350/) } });
    expect(await guardarContrato(sj.id, { uso: "GANADERO", hectareas: "100", forma: "MONTO_HA", valorHa: "50" }, null, actor)).toMatchObject({ ok: false, errores: { moneda: expect.any(String) } });
    const g = await guardarContrato(sj.id, { razonSocialId: String(jn), arrendador: "Gómez", uso: "GANADERO", hectareas: "100", forma: "MONTO_HA", moneda: "USD", valorHa: "50" }, null, actor);
    if (!g.ok) throw new Error(JSON.stringify(g.errores));
    // Con dos contratos hay que elegir el contrato del pago
    expect(await registrarPagoArrendamiento({ campoId: sj.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "2000" }, actor)).toMatchObject({ ok: false });
    expect(await registrarPagoArrendamiento({ campoId: sj.id, contratoId: g.id, ciclo: "2026/2027", fecha: "2026-07-12", cantidad: "2000" }, actor)).toMatchObject({ ok: true });
    expect((await prisma.pagoArrendamiento.findFirstOrThrow()).contratoId).toBe(g.id);

    const c = await costosCampania("2026/2027", { hoy: f("2026-10-11") });
    const x = c.campos.find((k) => k.campo === "San Jorge")!;
    // Agrícola: 2000 qq × 32.000 = $64.000.000; ganadero: USD 5.000 → pagado 2.000 ($2.600.000) + 3.000 × 1400 ($4.200.000)
    expect(x.costo.contratos.map((k) => [k.uso, k.costo.total.ars.toString()])).toEqual([["AGRICOLA", "64000000"], ["GANADERO", "6800000"]]);
    expect(x.costo.total.ars.toString()).toBe("70800000");
    const sep = separarGanaderia(x.reparto);
    expect([sep.agricola.costo.ars.toString(), sep.ganaderia.costo.ars.toString()]).toEqual(["64000000", "6800000"]);
    expect(x.reparto.lotes.map((l) => [l.lote, l.costo.ars.toString()])).toEqual([["A", "64000000"], ["B", "6800000"]]);
    // Filtro por razón social: la otra solo ve el contrato ganadero y el ganado; la predeterminada, lo agrícola
    const otra = (await costosCampania("2026/2027", { hoy: f("2026-10-11"), rs: jn })).campos;
    expect(otra.map((k) => [k.campo, k.costo.total.ars.toString(), k.usos.map((u) => u.tipo).join()])).toEqual([["San Jorge", "6800000", "GANADO"]]);
    const pred = (await costosCampania("2026/2027", { hoy: f("2026-10-11"), rs: cf })).campos;
    expect(pred.find((k) => k.campo === "San Jorge")!.usos.map((u) => u.tipo)).toEqual(["CULTIVO", "CULTIVO"]);
    expect(pred.map((k) => k.campo)).toEqual(expect.arrayContaining(["La Esperanza", "El Propio", "San Jorge"]));
    // Varios arrendadores para todo el campo (La Esperanza 500 ha: 3 contratos «campo entero»)
    const esp = await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" }, include: { contratos: true } });
    await prisma.contratoArrendamiento.update({ where: { id: esp.contratos[0].id }, data: { hectareas: "200" } });
    for (const [ar, ha] of [["Arrendador 2", "200"], ["Arrendador 3", "100"]]) expect((await guardarContrato(esp.id, { razonSocialId: String(jn), arrendador: ar, hectareas: ha, forma: "GRANO_HA", grano: "SOJA", valorHa: "10" }, null, actor)).ok).toBe(true);
    const e2 = (await costosCampania("2026/2027", { hoy: f("2026-10-11") })).campos.find((k) => k.campo === "La Esperanza")!;
    expect(e2.costo.contratos.length).toBe(3);
    expect(e2.costo.total.ars.toString()).toBe("160000000"); // 5000 qq × 32.000
  });
});
