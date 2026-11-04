import { beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { LINEAS, amortizacionDelMes, detalleLinea, lineaDeGasto, mesesEntre, resultadoCamiones } from "@/lib/costos/resultadoCamiones";
import { confirmarImportacionGastos, prepararImportacionGastos, tipoDeGasto } from "@/lib/flota/importarGastos";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: Decimal | null | undefined) => x?.toString() ?? null;

describe("FB-081: reglas del estado de resultados de camiones", () => {
  it("meses, amortización que se repite hasta que cambia y categorías de gasto", () => {
    expect(mesesEntre("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    const regs = [{ desde: d("2026-07-01"), valorMensual: "100000" }, { desde: d("2026-09-01"), valorMensual: "120000" }];
    expect([d("2026-06-01"), d("2026-08-01"), d("2026-09-01"), d("2027-03-01")].map((m) => amortizacionDelMes(regs, m).toString())).toEqual(["0", "100000", "120000", "120000"]);
    expect(["LEYES_SOCIALES", "SEGURO", "PATENTE", "RASTREO", "VTV", "LAVADO"].map((c) => lineaDeGasto(c))).toEqual(["leyesSociales", "gastosFijos", "gastosFijos", "gastosFijos", "revisionTecnica", "otros"]);
    expect(["Leyes sociales", "F931", "Seguro", "Rastreo satelital", "GPS", "VTV", "Revisión técnica", "Otros", "cualquier cosa"].map(tipoDeGasto)).toEqual(["LEYES_SOCIALES", "LEYES_SOCIALES", "SEGURO", "RASTREO", "RASTREO", "VTV", "VTV", "OTRO", "?"]);
  });
});

describe("FB-081: estado de resultados de camiones mes a mes", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tipoC = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const tipoA = await prisma.tipoEquipo.findFirstOrThrow({ where: { categoria: "ACOPLADO" } });
    ctx.c1 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-01", patente: "AB111CD", estadoId: disp.id } })).id;
    ctx.c2 = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoC.id, interno: "C-02", patente: "AB222CD", estadoId: disp.id } })).id;
    ctx.a1 = (await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tipoA.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } })).id;
    ctx.ch1 = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222", sueldoFijo: "300000" } })).id;
    ctx.ch2 = (await prisma.chofer.create({ data: { nombre: "Ana", apellido: "Gómez", dni: "20333444", sueldoFijo: "90000" } })).id;
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Cerealera SA" } })).id;
    ctx.propia = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", interno: true } })).id;
    ctx.o = (await prisma.lugar.create({ data: { nombre: "Villaguay" } })).id;
    ctx.dst = (await prisma.lugar.create({ data: { nombre: "Rosario" } })).id;
    const viaje = (o: Record<string, unknown>) => prisma.viaje.create({ data: { clienteId: ctx.cli, origenId: ctx.o, destinoId: ctx.dst, estado: "FINALIZADO", toneladas: "30", ...o } as never });
    ctx.v1 = (await viaje({ fecha: d("2026-08-05"), camionId: ctx.c1, acopladoId: ctx.a1, choferId: ctx.ch1, importe: "1000000", comisionImporte: "100000" })).id;
    // Viaje interno (cliente Campo Fértil): no es facturación, pero el chofer cobra la comisión
    await viaje({ fecha: d("2026-08-15"), clienteId: ctx.propia, camionId: ctx.c1, acopladoId: ctx.a1, choferId: ctx.ch1, importe: "500000", comisionImporte: "50000" });
    await viaje({ fecha: d("2026-08-21"), camionId: ctx.c1, choferId: ctx.ch1, importe: "999999", estado: "CANCELADO" });
    await prisma.gastoViaje.create({ data: { viajeId: ctx.v1, tipo: "PEAJE", importe: "10000", fecha: d("2026-08-05") } });
    await prisma.gastoViaje.create({ data: { viajeId: ctx.v1, tipo: "VIATICO", importe: "5000", fecha: d("2026-08-05") } });
    const carga = (fecha: string, importe: string, odometro: number) => prisma.cargaCombustible.create({ data: { fecha: d(fecha), equipoId: ctx.c1, litros: "100", precioLitro: "1", importe, odometro } });
    await carga("2026-07-30", "777777", 100000);
    await carga("2026-08-05", "200000", 100500);
    await carga("2026-08-25", "100000", 101500);
    await prisma.mantenimiento.create({ data: { equipoId: ctx.c1, fecha: d("2026-08-10"), tipo: "PREVENTIVO", servicio: "Service", costoTotal: "150000" } });
    await prisma.mantenimiento.create({ data: { equipoId: ctx.a1, fecha: d("2026-08-12"), tipo: "CORRECTIVO", servicio: "Frenos", costoTotal: "40000" } });
    const gasto = (equipoId: number, categoria: string, importe: string) => prisma.gastoFlota.create({ data: { equipoId, fecha: d("2026-08-01"), categoria, descripcion: categoria, importe } });
    await gasto(ctx.c1, "SEGURO", "60000");
    await gasto(ctx.c2, "SEGURO", "50000");
    await gasto(ctx.c2, "RASTREO", "15000");
    await gasto(ctx.c1, "LEYES_SOCIALES", "80000");
    await gasto(ctx.c1, "VTV", "20000");
    await prisma.amortizacionCamion.createMany({ data: [{ equipoId: ctx.c1, desde: d("2026-07-01"), valorMensual: "100000" }, { equipoId: ctx.c1, desde: d("2026-09-01"), valorMensual: "120000" }] });
  });

  it("flota completa: facturación a terceros menos todos los costos del mes; litros por km", async () => {
    const r = await resultadoCamiones("2026-08", "2026-09");
    const ago = r.meses[0];
    expect(Object.fromEntries(Object.entries(ago.lineas).map(([k, v]) => [k, v.toString()]))).toEqual({
      facturacion: "1000000", liquidacionChoferes: "540000", leyesSociales: "80000", gastosViaje: "5000", combustible: "300000",
      mantenimiento: "190000", cubiertas: "0", peajes: "10000", amortizacion: "100000", gastosFijos: "125000", revisionTecnica: "20000", otros: "0",
    });
    expect(s(ago.resultado)).toBe("-370000");
    expect([ago.km, s(ago.litros), s(ago.litrosKm), ago.viajes]).toEqual([1500, "200", "0.133", 2]);
    // Septiembre: solo la amortización nueva (y el sueldo de los choferes sin viajes)
    expect([s(r.meses[1].lineas.amortizacion), s(r.meses[1].lineas.liquidacionChoferes)]).toEqual(["120000", "390000"]);
    expect(s(r.total.resultado)).toBe(String(-370000 - 120000 - 390000));
    // FB-098: el desglose por chofer (comisión de viajes + sueldo fijo) suma exactamente la línea, mes a mes
    for (const m of [...r.meses, { lineas: r.total.lineas, choferes: r.total.choferes }]) {
      const suma = [...m.choferes.values()].reduce((a, x) => a + Number(x.comision) + Number(x.sueldo) + Number(x.ajustes), 0);
      expect(suma).toBe(Number(m.lineas.liquidacionChoferes));
    }
    expect(r.choferes.length).toBeGreaterThan(0);
    // FB-099: km cargados de los viajes del mes (o los reales) y su % sobre los km recorridos
    await prisma.viaje.updateMany({ where: { fecha: { gte: d("2026-08-01"), lte: d("2026-08-31") } }, data: { kmCargados: 600 } });
    const r2 = await resultadoCamiones("2026-08", "2026-08");
    expect([r2.meses[0].km, r2.meses[0].kmCargados, s(r2.meses[0].pctCargados)]).toEqual([1500, 1200, "80"]);
    expect([r2.total.kmCargados, s(r2.total.pctCargados)]).toEqual([1200, "80"]);
  });

  it("FB-151: el detalle de cada renglón suma lo mismo que la tabla (flota completa y por camión)", async () => {
    for (const camion of [null, ctx.c1]) {
      const r = await resultadoCamiones("2026-08", "2026-09", camion);
      for (const [k] of LINEAS) {
        const det = await detalleLinea("2026-08", "2026-09", k, camion);
        expect([k, det.reduce((a, x) => a.add(x.importe), new Decimal(0)).toFixed(2)]).toEqual([k, r.total.lineas[k].toFixed(2)]);
      }
    }
  });

  it("por camión: solo lo suyo (el acoplado con el que viajó va al tractor; el sueldo sin viajes no)", async () => {
    const r = await resultadoCamiones("2026-08", "2026-08", ctx.c1);
    const l = r.meses[0].lineas;
    expect([l.facturacion, l.liquidacionChoferes, l.mantenimiento, l.gastosFijos, l.amortizacion].map(s)).toEqual(["1000000", "450000", "190000", "60000", "100000"]);
    expect([...r.meses[0].choferes.values()].reduce((a, x) => a + Number(x.comision) + Number(x.sueldo) + Number(x.ajustes), 0)).toBe(450000);
    expect(s(r.meses[0].resultado)).toBe("-215000");
    const c2 = await resultadoCamiones("2026-08", "2026-08", ctx.c2);
    expect([s(c2.meses[0].lineas.gastosFijos), s(c2.meses[0].resultado), c2.meses[0].litrosKm]).toEqual(["65000", "-65000", null]);
  });

  it("FB-102: los ajustes del chofer van a liquidación o a gastos de viaje según su clasificación", async () => {
    const { crearAjuste, cambiarImputacionAjuste } = await import("@/lib/choferes/cuentaCorriente");
    const base = (await resultadoCamiones("2026-08", "2026-08", ctx.c1)).meses[0].lineas;
    const actor = (await prisma.usuario.findFirstOrThrow()).id;
    await crearAjuste({ choferId: ctx.ch1, fecha: d("2026-08-20"), tipo: "A_FAVOR", concepto: "Premio", importe: "40000", imputacion: "LIQUIDACION" }, actor);
    await crearAjuste({ choferId: ctx.ch1, fecha: d("2026-08-20"), tipo: "A_FAVOR", concepto: "Gastos viajes", importe: "25000", imputacion: "GASTO_VIAJE" }, actor);
    await crearAjuste({ choferId: ctx.ch1, fecha: d("2026-08-21"), tipo: "EN_CONTRA", concepto: "Faltante", importe: "5000", imputacion: "LIQUIDACION" }, actor);
    const sinClasificar = await crearAjuste({ choferId: ctx.ch1, fecha: d("2026-08-22"), tipo: "A_FAVOR", concepto: "Otro", importe: "9999" }, actor);
    const r = await resultadoCamiones("2026-08", "2026-08", ctx.c1);
    const l = r.meses[0].lineas;
    expect([Number(l.liquidacionChoferes) - Number(base.liquidacionChoferes), Number(l.gastosViaje) - Number(base.gastosViaje), r.ajustesSinClasificar]).toEqual([35000, 25000, 1]);
    expect(Number(r.total.choferes.get(ctx.ch1)!.ajustes)).toBe(35000);
    // Se clasifica después: entra a gastos de viaje
    await cambiarImputacionAjuste(sinClasificar, "GASTO_VIAJE", actor);
    const r2 = await resultadoCamiones("2026-08", "2026-08", ctx.c1);
    expect([Number(r2.meses[0].lineas.gastosViaje) - Number(base.gastosViaje), r2.ajustesSinClasificar]).toEqual([34999, 0]);
  });

  it("importa gastos con número de factura, sin duplicar", async () => {
    const csv = [
      "Fecha;Camión;Tipo de gasto;Importe;N° de factura;Descripción",
      "01/09/2026;C-01;Leyes sociales;850.000;;F931 agosto",
      "05/09/2026;AB222CD;Seguro;210000;0003-00012345;Cuota",
      "05/09/2026;ab 222 cd;Seguro;210000;0003-00012345;Repetida",
      "05/09/2026;ZZZ;Seguro;1;;",
      "06/09/2026;C-01;Peluquería;1;;",
    ].join("\n");
    const p = await prepararImportacionGastos(leerCsv(csv));
    expect(p.filas.map((f) => f.errores.length ? f.errores[0].slice(0, 22) : "ok")).toEqual(["ok", "ok", "repetido en la fila 3 ", "no se encontró el cami", "tipo de gasto “Peluque"]);
    expect(p.total).toBe("1060000.00");
    const r = await confirmarImportacionGastos(p.filas.filter((f) => !f.errores.length), actor);
    expect(r.ok && r.r).toMatchObject({ gastos: 2, total: "1060000.00" });
    expect(await prisma.gastoFlota.count({ where: { numeroFactura: "0003-00012345" } })).toBe(1);
    // Reimportar: ya cargados
    const p2 = await prepararImportacionGastos(leerCsv(csv));
    expect(p2.filas.slice(0, 2).map((f) => f.errores[0])).toEqual(["ya está cargado (mismo camión, fecha, tipo e importe)", "la factura 0003-00012345 ya está cargada para este camión"]);
    const res = await resultadoCamiones("2026-09", "2026-09", ctx.c1);
    expect(s(res.meses[0].lineas.leyesSociales)).toBe("850000");
  });
});
