// FB-424/425: servicios que cobra el comprador por cada CTG (lista de precios por comprador, calculados en el egreso),
// liquidación del comprador como su papel (factor, flete, IVA, deducciones, neto) y reparto de los servicios por contrato.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarEgreso, type EntradaEgreso } from "@/lib/planta/egresos";
import { agregarFijacion, anularLiquidacion, gastosComprador, guardarContratoCereal, guardarLiquidacion, serviciosPorContrato } from "@/lib/planta/contratos";
import { calcularServicios, type PrecioComprador } from "@/lib/planta/serviciosCalculo";
import { agregarServiciosFaltantes, asignarFacturaServicios, completarServiciosComprador, egresosSinServicios, guardarPrecioComprador, listarServiciosComprador, totalesPorFactura } from "@/lib/planta/serviciosComprador";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const c = {} as Record<string, number>;
const t = (v: { toString(): string }) => Number(v.toString());
// Lista de Cargill del ejemplo (CTG 10135889855): comisión 10 US$/t, flete largo $ 42.000/t, laboratorio 25,88 US$ por
// CTG, paritaria 4 US$/t (t con merma); punto excedente 4 US$ por punto desde 9,5 % y secada 4 US$/t (t de descarga)
const LISTA: Omit<PrecioComprador, "compradorId">[] = [
  { productoId: null, concepto: "COMISION_PLANTA", calculo: "TN_MERMA", precio: 10, moneda: "USD", humedadDesde: null, porFraccion: true },
  { productoId: null, concepto: "FLETE", calculo: "TN_MERMA", precio: 42000, moneda: "ARS", humedadDesde: null, porFraccion: true },
  { productoId: null, concepto: "LABORATORIO", calculo: "UNIDAD", precio: 25.88, moneda: "USD", humedadDesde: null, porFraccion: true },
  { productoId: null, concepto: "PARITARIA", calculo: "TN_MERMA", precio: 4, moneda: "USD", humedadDesde: null, porFraccion: true },
  { productoId: null, concepto: "HUMEDAD_EXCEDENTE", calculo: "PUNTO_EXCEDENTE", precio: 4, moneda: "USD", humedadDesde: 9.5, porFraccion: true },
  { productoId: null, concepto: "SECADA", calculo: "SECADA", precio: 4, moneda: "USD", humedadDesde: null, porFraccion: true },
];

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  c.colza = (await prisma.productoCarga.upsert({ where: { nombre: "Colza" }, update: { humedadBase: "8.5", esCereal: true }, create: { nombre: "Colza", humedadBase: "8.5", esCereal: true } })).id;
  c.cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
  c.cargill = (await prisma.cliente.create({ data: { razonSocial: "Cargill" } })).id;
});
const egreso = async (o: Partial<EntradaEgreso>) => {
  const r = await guardarEgreso({ fecha: "2026-10-31", productoId: String(c.colza), titularId: String(c.cf), kgNetos: "35700", directo: "1", silos: {}, compradorId: String(c.cargill), ...o }, null, actor);
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r.id;
};

describe("FB-424: servicios del comprador por CTG", () => {
  it("calcula como el detalle de Cargill (CTG …7135: 35,70 t de descarga, 33,83 t con merma, humedad 12,3 %)", () => {
    const s = calcularServicios(LISTA.map((p) => ({ ...p, compradorId: 1 })), { productoId: 1, kgNetos: 35700, kgDescargados: 35700, kgAplicados: 33827, humedadDescarga: 12.3 }, 8.5);
    expect(s.map((x) => [x.concepto, x.cantidad, x.puntos, x.importe, x.moneda])).toEqual([
      ["COMISION_PLANTA", 33.83, null, 338.3, "USD"], ["FLETE", 33.83, null, 1420860, "ARS"], ["LABORATORIO", 1, null, 25.88, "USD"],
      ["PARITARIA", 33.83, null, 135.32, "USD"], ["HUMEDAD_EXCEDENTE", 35.7, 3, 428.4, "USD"], ["SECADA", 35.7, null, 142.8, "USD"],
    ]);
    // Seca (por debajo de la base): ni secada ni punto excedente
    expect(calcularServicios(LISTA.map((p) => ({ ...p, compradorId: 1 })), { productoId: 1, kgNetos: 30000, kgDescargados: 30000, kgAplicados: 30000, humedadDescarga: 8 }, 8.5).map((x) => x.concepto)).toEqual(["COMISION_PLANTA", "FLETE", "LABORATORIO", "PARITARIA"]);
  });

  it("el egreso toma los servicios de la lista del comprador; los del formulario mandan; completar los que faltan", async () => {
    for (const p of LISTA) expect(await guardarPrecioComprador({ compradorId: String(c.cargill), productoId: "", concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "", porFraccion: true }, actor)).toEqual({ ok: true });
    expect(await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: "SECADA", calculo: "SECADA", precio: "5", moneda: "USD" }, actor)).toMatchObject({ ok: false });
    const e1 = await egreso({ kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" });
    const sv = await prisma.servicioEgreso.findMany({ where: { egresoId: e1 }, orderBy: { id: "asc" } });
    expect(sv.map((x) => [x.concepto, t(x.importe)])).toEqual([["COMISION_PLANTA", 338.3], ["FLETE", 1420860], ["LABORATORIO", 25.88], ["PARITARIA", 135.32], ["HUMEDAD_EXCEDENTE", 428.4], ["SECADA", 142.8]]);
    // Desde el formulario: lo cargado (con N° de factura) reemplaza lo anterior
    const r = await guardarEgreso({ fecha: "2026-10-31", productoId: String(c.colza), titularId: String(c.cf), kgNetos: "35700", directo: "1", silos: {}, compradorId: String(c.cargill), serviciosEnviados: true,
      servicios: [{ concepto: "SECADA", calculo: "SECADA", precio: "4", moneda: "USD", cantidad: "35,7", factura: "555000022850" }, { concepto: "HUMEDAD_EXCEDENTE", calculo: "PUNTO_EXCEDENTE", precio: "4", moneda: "USD", cantidad: "35,7", puntos: "3" }] }, e1, actor);
    expect(r.ok).toBe(true);
    expect((await prisma.servicioEgreso.findMany({ where: { egresoId: e1 }, orderBy: { id: "asc" } })).map((x) => [x.concepto, t(x.importe), x.factura])).toEqual([["SECADA", 142.8, "555000022850"], ["HUMEDAD_EXCEDENTE", 428.4, null]]);
    // Un egreso cargado antes de la lista (sin servicios) se completa
    await prisma.servicioEgreso.deleteMany({ where: { egresoId: e1 } });
    expect(await completarServiciosComprador(c.cargill, actor)).toEqual({ hechos: 1, revisados: 1 });
  });

  it("liquidación como el papel de Cargill; el precio del contrato y los servicios repartidos según lo aplicado", async () => {
    for (const p of LISTA) await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "" }, actor);
    const e1 = await egreso({ ctg: "10135871655", kgNetos: "31520", kgDescargados: "31520", kgAplicados: "29797", humedadDescarga: "12,5" });
    const e2 = await egreso({ ctg: "10135889855", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" });
    const rc = await guardarContratoCereal({ numero: "901521421AC", fecha: "2026-06-15", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "28,04", aFijar: "SI" }, null, actor);
    if (!rc.ok) throw new Error(JSON.stringify(rc.errores));
    expect((await agregarFijacion(rc.id, { fecha: "2026-11-02", toneladas: "28,04", precio: "538", moneda: "USD" }, actor)).ok).toBe(true);
    // 26.260 kg de la primera y 1.780 kg de la segunda; precio y deducciones del papel (en pesos)
    const r = await guardarLiquidacion(rc.id, { fecha: "2026-11-04", numero: "8755613", [`ctg__${e1}`]: "26,26", [`ctg__${e2}`]: "1,78", precioTn: "810.984,06", monedaPrecio: "ARS", factorPct: "90", fleteTn: "42.000,04", ivaPct: "10,5", deducciones: "13.415,40", detalleDeducciones: "Sellado y derecho de registro" }, actor);
    expect(r).toEqual({ ok: true });
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc.id } });
    // FB-426: el ingreso de la cosecha es el precio lleno (28,04 × 810.984,06); el IVA y el neto, sobre el precio de la operación
    expect([t(l.toneladas!), t(l.importeBruto!), t(l.iva!), t(l.netoPagar!)]).toEqual([28.04, 22739993.04, 2025272.83, 21300170.05]); // igual que el papel (LPG 330132854143)
    // Servicios: los de la …7135 entran en la proporción aplicada (1,78 de 33,827 t)
    const sp = await serviciosPorContrato([rc.id]);
    const flete2 = sp.find((g) => g.egresoId === e2 && g.concepto === "FLETE")!;
    expect(t(flete2.importe)).toBe(Math.round((1420860 * 1.78 / 33.827) * 100) / 100);
    expect((await gastosComprador([rc.id])).get(rc.id)?.faltaDolar).toBe(true); // los de US$ necesitan el dólar del día
    expect(t(l.factorTn!)).toBe(81098.406); // FB-439: factor 90 % = 10 % del precio
    // FB-439: precio en US$, factor en % y flete en pesos por t: (538 − 10 %) × 1.542 − 42.000 = $ 704.636,40 por t
    const e3 = await egreso({ ctg: "10135899999", kgNetos: "28040", kgDescargados: "28040", kgAplicados: "28040", humedadDescarga: "8" });
    const rc2 = await guardarContratoCereal({ numero: "FB439", fecha: "2026-06-15", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "28,04", aFijar: "SI" }, null, actor);
    if (!rc2.ok) throw new Error(JSON.stringify(rc2.errores));
    expect(await guardarLiquidacion(rc2.id, { fecha: "2026-12-15", [`ctg__${e3}`]: "28,04", precioTn: "538", monedaPrecio: "USD", factorPct: "101", cotizacion: "1542" }, actor)).toMatchObject({ ok: false, error: /factor/ });
    expect(await guardarLiquidacion(rc2.id, { fecha: "2026-12-15", [`ctg__${e3}`]: "28,04", precioTn: "538", monedaPrecio: "USD", factorPct: "90", fleteTn: "42000", cotizacion: "1542", ivaPct: "10,5", deducciones: "13415" }, actor)).toEqual({ ok: true });
    const l2 = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc2.id } });
    expect([t(l2.factorTn!), t(l2.fleteTn!), t(l2.importeBruto!), t(l2.iva!), t(l2.netoPagar!)]).toEqual([53.8, 42000, 23261871.84, 2074590.49, 21819180.15]);
  });

  it("FB-440: dólar del día anterior y servicios de la CTG descontados en la liquidación (no se facturan aparte)", async () => {
    expect(await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: "PARITARIA", calculo: "TN_MERMA", precio: "4", moneda: "USD" }, actor)).toEqual({ ok: true });
    const e1 = await egreso({ ctg: "10135800001", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "8" });
    const par = await prisma.servicioEgreso.findFirstOrThrow({ where: { egresoId: e1, concepto: "PARITARIA" } });
    expect(t(par.importe)).toBe(135.32);
    for (const [f, v] of [["2026-11-03", "1500"], ["2026-11-04", "1600"]]) await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA_COMPRA", fecha: new Date(`${f}T00:00:00Z`), valor: v, fuente: "MANUAL" } });
    const rc = await guardarContratoCereal({ numero: "FB440", fecha: "2026-06-15", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "40", aFijar: "SI" }, null, actor);
    if (!rc.ok) throw new Error(JSON.stringify(rc.errores));
    expect(await guardarLiquidacion(rc.id, { fecha: "2026-11-04", numero: "L-1", [`ctg__${e1}`]: "33,827", precioTn: "500", monedaPrecio: "USD", [`srvliq__${par.id}`]: "1" }, actor)).toEqual({ ok: true });
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc.id } });
    // Dólar del 03/11 (el día anterior): 33,827 t × US$ 500 × 1.500 = $ 25.370.250 − paritaria US$ 135,32 × 1.500 = $ 202.980
    expect([t(l.cotizacion!), t(l.serviciosDescontados!), t(l.netoPagar!)]).toEqual([1500, 202980, 25167270]);
    const p2 = await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: par.id } });
    expect([p2.factura, t(p2.cotizacion!)]).toEqual(["Liquidación L-1", 1500]);
    expect((await listarServiciosComprador({})).some((x) => x.id === par.id)).toBe(false); // ya no está pendiente de facturar
    // Anulada la liquidación, vuelve a quedar pendiente
    expect((await anularLiquidacion(l.id, "prueba", actor)).ok).toBe(true);
    expect((await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: par.id } })).factura).toBeNull();
  });

  it("FB-443: comisión por t (descuento comercial) antes del factor: reproduce la LPG de Cargill (COE 330132854143)", async () => {
    const e1 = await egreso({ ctg: "10135871655", kgNetos: "31520", kgDescargados: "31520", kgAplicados: "29797", humedadDescarga: "8" });
    const e2 = await egreso({ ctg: "10135889855", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "8" });
    const rc = await guardarContratoCereal({ numero: "901521421", fecha: "2026-06-16", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "46,45", aFijar: "SI" }, null, actor);
    if (!rc.ok) throw new Error(JSON.stringify(rc.errores));
    const base = { fecha: "2026-11-04", numero: "330132854143", [`ctg__${e1}`]: "26,26", [`ctg__${e2}`]: "1,78", precioTn: "538", monedaPrecio: "USD", cotizacion: "1542", factorPct: "90", fleteTn: "42.000,04", ivaPct: "10,5", deducciones: "13.415,40" };
    expect(await guardarLiquidacion(rc.id, { ...base, comisionTn: "600" }, actor)).toMatchObject({ ok: false, error: /comisión/ });
    // Comisión US$ 12,07 por t (el «Desc. comercial» del papel); factor 90 sobre US$ 525,93; flete $ 42.000,04
    expect(await guardarLiquidacion(rc.id, { ...base, comisionTn: "12,07" }, actor)).toEqual({ ok: true });
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc.id } });
    expect([t(l.descComercialTn!), t(l.factorTn!), t(l.importeBruto!), t(l.iva!), t(l.netoPagar!)]).toEqual([12.07, 52.593, 23261871.84, 2025272.83, 21300170.05]); // el papel: IVA 2.025.272,83, neto 21.300.170,05
  });

  it("FB-444: totales por factura (y sin factura) y filtro por N° de factura", async () => {
    for (const p of LISTA.filter((x) => ["SECADA", "HUMEDAD_EXCEDENTE", "FLETE"].includes(x.concepto))) await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "" }, actor);
    const e1 = await egreso({ kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" });
    const sv = await prisma.servicioEgreso.findMany({ where: { egresoId: e1 } });
    const id = (k: string) => sv.find((x) => x.concepto === k)!.id;
    expect(await asignarFacturaServicios([id("SECADA"), id("HUMEDAD_EXCEDENTE")], { factura: "555000022850", cotizacion: "1.500", fecha: "2026-11-20" }, actor)).toMatchObject({ ok: true });
    const tot = await totalesPorFactura();
    // Sin factura: el flete largo ($ 1.420.860); la factura: secada US$ 142,80 + punto excedente US$ 428,40 = US$ 571,20 × 1.500
    expect(tot.map((x) => [x.factura, x.servicios, Math.round(x.usd * 100) / 100, x.ars, Math.round(x.pesos * 100) / 100, x.faltaDolar])).toEqual([[null, 1, 0, 1420860, 1420860, false], ["555000022850", 2, 571.2, 0, 856800, false]]);
    expect((await listarServiciosComprador({ factura: "22850" })).map((x) => x.concepto).sort()).toEqual(["HUMEDAD_EXCEDENTE", "SECADA"]);
  });

  it("FB-446: comisión en % del precio y paritaria por t liquidada (no por la CTG entera)", async () => {
    expect(await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: "PARITARIA", calculo: "TN_MERMA", precio: "4", moneda: "USD" }, actor)).toEqual({ ok: true });
    const e1 = await egreso({ ctg: "10135800002", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "8" });
    const par = await prisma.servicioEgreso.findFirstOrThrow({ where: { egresoId: e1, concepto: "PARITARIA" } });
    const rc = await guardarContratoCereal({ numero: "FB446", fecha: "2026-06-15", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "20", aFijar: "SI" }, null, actor);
    if (!rc.ok) throw new Error(JSON.stringify(rc.errores));
    const base = { fecha: "2026-11-04", numero: "L-446", [`ctg__${e1}`]: "20", precioTn: "500", monedaPrecio: "USD", cotizacion: "1000", comisionPct: "2", paritariaTn: "4", factorPct: "90", fleteTn: "1000", ivaPct: "10,5", deducciones: "4440" };
    // Con la paritaria por t no se tilda también la de la CTG
    expect(await guardarLiquidacion(rc.id, { ...base, [`srvliq__${par.id}`]: "1" }, actor)).toMatchObject({ ok: false, error: /paritaria/ });
    expect(await guardarLiquidacion(rc.id, base, actor)).toEqual({ ok: true });
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc.id } });
    // FB-457: US$ 500 − comisión 2 % (10) − paritaria 4 = subtotal 486; − factor 10 % (48,6) = 437,4 × 1.000 = $ 437.400
    // − flete $ 1.000 = $ 436.400 por t; × 20 t = total de la operación $ 8.728.000; + IVA 10,5 % ($ 916.440) = importe
    // bruto $ 9.644.440; − deducciones $ 4.440 = total a cobrar $ 9.640.000
    expect([t(l.descComercialTn!), t(l.paritariaTn!), t(l.factorTn!), t(l.iva!), l.serviciosDescontados, t(l.netoPagar!), l.paritariaGasto, l.paritariaEnPrecio]).toEqual([10, 4, 48.6, 916440, null, 9640000, false, true]);
    // La paritaria de la CTG queda descontada en la liquidación (no pendiente de facturar); anulada, vuelve
    expect((await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: par.id } })).factura).toBe("Liquidación L-446");
    expect((await anularLiquidacion(l.id, "prueba", actor)).ok).toBe(true);
    expect((await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: par.id } })).factura).toBeNull();
    // Si la CTG no tiene paritaria cargada, la de la liquidación cuenta como gasto
    await prisma.servicioEgreso.delete({ where: { id: par.id } });
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-447" }, actor)).toEqual({ ok: true });
    expect((await prisma.liquidacionContrato.findFirstOrThrow({ where: { numero: "L-447" } })).paritariaGasto).toBe(true);
    // FB-459: ajuste por redondeo después de las deducciones (negativo resta, positivo suma)
    expect((await anularLiquidacion((await prisma.liquidacionContrato.findFirstOrThrow({ where: { numero: "L-447" } })).id, "prueba", actor)).ok).toBe(true);
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-448", ajusteRedondeo: "abc" }, actor)).toMatchObject({ ok: false, error: /redondeo/ });
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-448", ajusteRedondeo: "-0,05" }, actor)).toEqual({ ok: true });
    const l448 = await prisma.liquidacionContrato.findFirstOrThrow({ where: { numero: "L-448" } });
    expect([t(l448.ajusteRedondeo!), t(l448.netoPagar!)]).toEqual([-0.05, 9639999.95]);
    // FB-463: varias deducciones, cada una con su concepto (reemplazan al campo único)
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-449", deducciones: "", ded__0__concepto: "Sellado", ded__0__importe: "4000", ded__1__concepto: "Retención de IVA", ded__1__importe: "440", ded__2__concepto: "", ded__2__importe: "" }, actor, l448.id)).toEqual({ ok: true });
    const l449 = await prisma.liquidacionContrato.findUniqueOrThrow({ where: { id: l448.id } });
    expect([t(l449.deducciones!), l449.detalleDeducciones, l449.deduccionesDetalle, t(l449.netoPagar!)]).toEqual([4440, "Sellado · Retención de IVA", [{ concepto: "Sellado", importe: "4000" }, { concepto: "Retención de IVA", importe: "440" }], 9640000]);
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-449", ded__0__concepto: "Sellado", ded__0__importe: "" }, actor, l448.id)).toMatchObject({ ok: false, error: /Sellado/ });
    // FB-464: una deducción con IVA 21 %: se descuenta el importe + su IVA
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-449", deducciones: "", ded__0__concepto: "Sellado", ded__0__importe: "4000", ded__1__concepto: "Gastos administrativos", ded__1__importe: "1000", ded__1__iva: "21" }, actor, l448.id)).toEqual({ ok: true });
    const l450 = await prisma.liquidacionContrato.findUniqueOrThrow({ where: { id: l448.id } });
    expect([t(l450.deducciones!), l450.deduccionesDetalle, t(l450.netoPagar!)]).toEqual([5210, [{ concepto: "Sellado", importe: "4000" }, { concepto: "Gastos administrativos", importe: "1000", ivaPct: "21", iva: "210" }], 9639230]);
    expect(await guardarLiquidacion(rc.id, { ...base, numero: "L-449", ded__0__concepto: "X", ded__0__importe: "10", ded__0__iva: "27" }, actor, l448.id)).toMatchObject({ ok: false, error: /IVA/ });
  });

  it("FB-460: modificar una liquidación la vuelve a calcular en el mismo registro (CTG y servicios incluidos)", async () => {
    const e1 = await egreso({ ctg: "10135800003", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "8" });
    const sv = await prisma.servicioEgreso.create({ data: { egresoId: e1, concepto: "SECADA", calculo: "FIJO", precio: "1000", cantidad: "1", importe: "1000", moneda: "ARS" } });
    const rc = await guardarContratoCereal({ numero: "FB460", fecha: "2026-06-15", compradorId: String(c.cargill), productoId: String(c.colza), toneladas: "30", aFijar: "SI" }, null, actor);
    if (!rc.ok) throw new Error(JSON.stringify(rc.errores));
    const base = { fecha: "2026-11-04", numero: "L-460", [`ctg__${e1}`]: "20", precioTn: "500", monedaPrecio: "USD", cotizacion: "1000", ivaPct: "10,5", ajusteRedondeo: "-0,17", [`srvliq__${sv.id}`]: "1" };
    expect(await guardarLiquidacion(rc.id, base, actor)).toEqual({ ok: true });
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: rc.id } });
    expect((await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: sv.id } })).factura).toBe("Liquidación L-460");
    // Sin la liquidación que se modifica, las 20 t de la CTG ya estarían liquidadas: al modificarla se liberan
    const mod = { ...base, [`ctg__${e1}`]: "25", ajusteRedondeo: "", [`srvliq__${sv.id}`]: "" };
    expect(await guardarLiquidacion(rc.id, mod, actor)).toMatchObject({ ok: false }); // sin «reemplaza» supera lo pendiente
    expect(await guardarLiquidacion(rc.id, mod, actor, l.id)).toEqual({ ok: true });
    const ls = await prisma.liquidacionContrato.findMany({ where: { contratoId: rc.id }, include: { aplicaciones: true } });
    expect(ls).toHaveLength(1);
    expect([ls[0].id, t(ls[0].toneladas!), ls[0].ajusteRedondeo, ls[0].serviciosDescontados, ls[0].aplicaciones.map((a) => t(a.toneladas))]).toEqual([l.id, 25, null, null, [25]]);
    // 25 t × US$ 500 × 1.000 = $ 12.500.000 + IVA 10,5 % = $ 13.812.500
    expect(t(ls[0].netoPagar!)).toBe(13812500);
    // El servicio que ya no se descuenta vuelve a pendiente de facturar
    expect((await prisma.servicioEgreso.findUniqueOrThrow({ where: { id: sv.id } })).factura).toBeNull();
    // Si la modificación no es válida, la liquidación queda como estaba
    expect(await guardarLiquidacion(rc.id, { ...mod, precioTn: "" }, actor, l.id)).toMatchObject({ ok: false });
    expect(t((await prisma.liquidacionContrato.findUniqueOrThrow({ where: { id: l.id } })).netoPagar!)).toBe(13812500);
    // Una anulada no se modifica
    expect((await anularLiquidacion(l.id, "prueba", actor)).ok).toBe(true);
    expect(await guardarLiquidacion(rc.id, mod, actor, l.id)).toMatchObject({ ok: false, error: /anulada/ });
  });

  it("FB-441: un servicio nuevo en la lista se agrega solo ese a los egresos que ya tienen servicios", async () => {
    for (const p of LISTA.filter((x) => x.concepto !== "PARITARIA")) await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "" }, actor);
    const e1 = await egreso({ kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" });
    // Uno con factura y otro que se sacó a mano: no se tocan
    await prisma.servicioEgreso.updateMany({ where: { egresoId: e1, concepto: "SECADA" }, data: { factura: "555000022850" } });
    await prisma.servicioEgreso.deleteMany({ where: { egresoId: e1, concepto: "LABORATORIO" } });
    await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: "PARITARIA", calculo: "TN_MERMA", precio: "4", moneda: "USD" }, actor);
    expect(await agregarServiciosFaltantes(null, actor, "PARITARIA")).toEqual({ egresos: 1, servicios: 1, revisados: 1 });
    const sv = await prisma.servicioEgreso.findMany({ where: { egresoId: e1 }, orderBy: { id: "asc" } });
    expect(sv.map((x) => [x.concepto, t(x.importe), x.factura])).toEqual([["COMISION_PLANTA", 338.3, null], ["FLETE", 1420860, null], ["HUMEDAD_EXCEDENTE", 428.4, null], ["SECADA", 142.8, "555000022850"], ["PARITARIA", 135.32, null]]);
    // Otra vez: ya lo tiene
    expect(await agregarServiciosFaltantes(null, actor, "PARITARIA")).toEqual({ egresos: 0, servicios: 0, revisados: 1 });
  });

  it("FB-428: sin kg aplicados, se calculan con la tabla de merma del cereal (como en el ingreso)", async () => {
    await prisma.productoCarga.update({ where: { id: c.colza }, data: { mermaVolatil: "0.476", tablaMermaHumedad: { create: [{ humedad: "12.3", porcentaje: "4.77" }, { humedad: "12.4", porcentaje: "4.88" }, { humedad: "12.5", porcentaje: "4.99" }] } } });
    const e = await egreso({ kgNetos: "31500", kgDescargados: "31440", humedadDescarga: "12,4" });
    // 4,88 % (tabla) + 0,476 % (volátil) = 5,356 % de 31.440 kg = 1.684 kg → 29.756 kg aplicados
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: e } })).kgAplicados).toBe(29756);
    // Si se escriben, mandan
    const e2 = await egreso({ kgNetos: "31500", kgDescargados: "31440", kgAplicados: "29000", humedadDescarga: "12,4" });
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: e2 } })).kgAplicados).toBe(29000);
  });

  it("FB-430: pendientes de facturar; se asigna factura y dólar (se conservan al editar el egreso) y se usan para pasar a pesos", async () => {
    for (const p of LISTA) await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "" }, actor);
    const e = await egreso({ ctg: "10135889855", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" });
    let pend = await listarServiciosComprador({ compradorId: c.cargill });
    expect(pend).toHaveLength(6);
    const secadas = pend.filter((x) => x.concepto === "SECADA" || x.concepto === "HUMEDAD_EXCEDENTE").map((x) => x.id);
    expect(await asignarFacturaServicios(secadas, { factura: "555000022850" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/dólar/) });
    expect(await asignarFacturaServicios(secadas, { factura: "555000022850", cotizacion: "1.542", fecha: "2026-11-04" }, actor)).toEqual({ ok: true, cantidad: 2 });
    pend = await listarServiciosComprador({ compradorId: c.cargill });
    expect(pend).toHaveLength(4);
    expect((await listarServiciosComprador({ compradorId: c.cargill, estado: "con" })).map((x) => [x.concepto, x.factura, t(x.cotizacion!)])).toEqual([["HUMEDAD_EXCEDENTE", "555000022850", 1542], ["SECADA", "555000022850", 1542]]);
    // Al guardar el egreso desde el formulario (misma factura), el dólar se conserva
    const actuales = await prisma.servicioEgreso.findMany({ where: { egresoId: e }, orderBy: { id: "asc" } });
    const r = await guardarEgreso({ fecha: "2026-10-31", productoId: String(c.colza), titularId: String(c.cf), kgNetos: "35700", kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3", directo: "1", silos: {}, compradorId: String(c.cargill), serviciosEnviados: true,
      servicios: actuales.map((x) => ({ concepto: x.concepto, calculo: x.calculo, precio: x.precio.toString().replace(".", ","), moneda: x.moneda, cantidad: x.cantidad.toString().replace(".", ","), puntos: x.puntos?.toString(), factura: x.factura ?? "" })) }, e, actor);
    expect(r.ok).toBe(true);
    expect((await prisma.servicioEgreso.findFirstOrThrow({ where: { egresoId: e, concepto: "SECADA" } })).cotizacion?.toString()).toBe("1542");
    // Quitar la factura
    expect(await asignarFacturaServicios(secadas.length ? (await prisma.servicioEgreso.findMany({ where: { egresoId: e, factura: { not: null } } })).map((x) => x.id) : [], { factura: "" }, actor)).toMatchObject({ ok: true, cantidad: 2 });
    expect(await listarServiciosComprador({ compradorId: c.cargill })).toHaveLength(6);
  });

  it("FB-434: egresos sin servicios, con el motivo; se calculan los que se pueden", async () => {
    const e1 = await egreso({ kgDescargados: "35700", kgAplicados: "33827", humedadDescarga: "12,3" }); // Cargill todavía sin lista
    const e2 = await egreso({ compradorId: "" });
    let sin = await egresosSinServicios();
    expect(sin.map((x) => [x.id, x.calculable, x.motivo])).toEqual([[e1, false, "Cargill no tiene lista de precios"], [e2, false, "No tiene comprador («Se le entrega a»)"]]);
    for (const p of LISTA) await guardarPrecioComprador({ compradorId: String(c.cargill), concepto: p.concepto, calculo: p.calculo, precio: String(p.precio).replace(".", ","), moneda: p.moneda, humedadDesde: p.humedadDesde ? "9,5" : "" }, actor);
    sin = await egresosSinServicios();
    expect(sin.find((x) => x.id === e1)?.calculable).toBe(true);
    expect(await completarServiciosComprador(null, actor)).toEqual({ hechos: 1, revisados: 1 });
    expect((await egresosSinServicios()).map((x) => x.id)).toEqual([e2]);
  });
});
