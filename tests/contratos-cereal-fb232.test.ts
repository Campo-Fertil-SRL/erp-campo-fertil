// FB-232: contratos de venta de cereal (FB-289: los egresos sin contrato quedan pendientes; las pruebas que venían de la
// aplicación automática aplican los egresos con el pase de FB-289, que reproduce lo que se aplicaba solo),
// pactado vs. entregado, fijaciones de precio (antes o después de entregar) y valor de lo entregado.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarEgreso, type EntradaEgreso } from "@/lib/planta/egresos";
import { agregarFijacion, anularContratoCereal, anularLiquidacion, gastosComprador, guardarLiquidacion, asignarEntregas, cancelarSaldo, contratosPendientes, reabrirSaldo, guardarContratoCereal, quitarFijacion, resumenContratos, fijarAplicacionesAutomaticas, aplicarEgreso, egresosPendientes } from "@/lib/planta/contratos";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const c = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  c.soja = (await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } })).id;
  c.maiz = (await prisma.productoCarga.upsert({ where: { nombre: "Maíz" }, update: {}, create: { nombre: "Maíz" } })).id;
  c.cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
  c.wag = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
  c.cargill = (await prisma.cliente.create({ data: { razonSocial: "Cargill" } })).id;
});

const contrato = async (numero: string, fecha: string, toneladas: string, productoId = c.soja) => {
  const r = await guardarContratoCereal({ numero, fecha, compradorId: String(c.cargill), productoId: String(productoId), toneladas, aFijar: "SI" }, null, actor);
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r.id;
};
const egreso = async (fecha: string, kg: string, o: Partial<EntradaEgreso> = {}) => {
  const r = await guardarEgreso({ fecha, productoId: String(c.soja), titularId: String(c.cf), kgNetos: kg, directo: "1", silos: {}, ...o }, null, actor);
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r.id;
};
const t = (v: { toString(): string }) => Number(v.toString());
/** FB-289: aplica los egresos como se aplicaban solos antes (graba el contrato en cada egreso) */
const comoAntes = () => fijarAplicacionesAutomaticas(null);

describe("FB-232: contratos de venta de cereal", () => {
  it("aplica las entregas propias del contrato más viejo al más nuevo y reparte un egreso entre dos", async () => {
    const nuevo = await contrato("B-2", "2026-10-15", "50");
    const viejo = await contrato("A-1", "2026-10-01", "40");
    await egreso("2026-11-01", "30000");
    const e2 = await egreso("2026-11-02", "30000");
    await egreso("2026-11-03", "40000");
    await egreso("2026-11-04", "25000", { titularId: String(c.wag) }); // de un tercero: no cuenta
    await egreso("2026-11-05", "5000", { productoId: String(c.maiz) }); // otro cereal: no cuenta
    // FB-289: sin contrato cargado no se aplican solos: quedan pendientes
    expect((await resumenContratos()).map((x) => t(x.entregado))).toEqual([0, 0]);
    expect((await egresosPendientes()).map((x) => t(x.pendiente))).toEqual([30, 30, 40, 5]);
    await comoAntes();
    const { porEgreso } = await asignarEntregas();
    expect(porEgreso.get(e2)!.map((p) => [p.contratoId, t(p.tn)])).toEqual([[viejo, 10], [nuevo, 20]]);
    const r = Object.fromEntries((await resumenContratos()).map((x) => [x.numero, [t(x.entregado), t(x.saldo), x.estado]]));
    expect(r).toEqual({ "A-1": [40, 0, "CUMPLIDO"], "B-2": [50, 0, "CUMPLIDO"] });
    // Lo que sobra queda sin contrato
    const ultimo = [...porEgreso.values()].flat().filter((p) => p.contratoId === null);
    expect(ultimo.map((p) => t(p.tn))).toEqual([10, 5]); // 10 t de soja y las 5 t de maíz (sin contratos)
  });

  it("cuenta los kg aplicados en destino (o descargados) antes que los netos; anular deja sus entregas pendientes (FB-289)", async () => {
    const a = await contrato("A", "2026-10-01", "100");
    const b = await contrato("B", "2026-10-02", "100");
    await egreso("2026-11-01", "30000", { kgDescargados: "29500", kgAplicados: "29000" });
    await egreso("2026-11-02", "30000", { kgDescargados: "29800" });
    await comoAntes();
    let r = await resumenContratos();
    expect(t(r[0].entregado)).toBe(58.8);
    expect(await anularContratoCereal(a, "mal cargado", actor)).toEqual({ ok: true });
    r = await resumenContratos({ incluirAnulados: true });
    expect(r.map((x) => [x.id, t(x.entregado), x.estado])).toEqual([[a, 0, "ANULADO"], [b, 0, "VIGENTE"]]);
    expect(t((await egresosPendientes()).reduce((s, x) => s + t(x.pendiente), 0))).toBe(58.8);
  });

  it("fijaciones: antes o después de entregar, sin pasar lo pactado; valor de lo entregado con lo fijado y estimado con la cotización", async () => {
    const id = await contrato("F", "2026-10-01", "100");
    await prisma.cotizacion.createMany({ data: [{ tipo: "DOLAR", fecha: new Date("2026-10-20"), valor: 1000, fuente: "MANUAL" }, { tipo: "SOJA", fecha: new Date("2026-10-20"), valor: 400000, fuente: "MANUAL" }] });
    expect(await agregarFijacion(id, { fecha: "2026-10-20", toneladas: "40", precio: "300", moneda: "USD" }, actor)).toEqual({ ok: true });
    expect(await agregarFijacion(id, { fecha: "2026-10-21", toneladas: "70", precio: "300", moneda: "USD" }, actor)).toMatchObject({ ok: false, errores: { toneladas: expect.stringMatching(/Quedan 60/) } });
    expect(await agregarFijacion(id, { fecha: "2026-10-21", toneladas: "10", precio: "320000", moneda: "ARS" }, actor)).toEqual({ ok: true });
    await egreso("2026-11-01", "60000");
    await comoAntes();
    const [r] = await resumenContratos({ id });
    expect([t(r.fijado), t(r.sinFijar), t(r.entregado), t(r.saldo)]).toEqual([50, 50, 60, 40]);
    expect(t(r.precioUsd!)).toBe(304); // (40×300 + 10×320) / 50
    // 40 t × US$300 × $1000 + 10 t × $320.000 = $15.200.000 fijado; 10 t sin fijar × $400.000 = $4.000.000 estimado
    expect([t(r.valorEntregadoArs), t(r.valorEstimadoArs)]).toEqual([15200000, 4000000]);
    // No se puede bajar lo pactado por debajo de lo fijado
    expect(await guardarContratoCereal({ numero: "F", fecha: "2026-10-01", compradorId: String(c.cargill), productoId: String(c.soja), toneladas: "45", aFijar: "SI" }, id, actor)).toMatchObject({ ok: false, errores: { toneladas: expect.any(String) } });
    const f = await prisma.fijacionContrato.findFirstOrThrow({ where: { contratoId: id, moneda: "ARS" } });
    expect(await quitarFijacion(f.id, actor)).toBe(id);
    expect(t((await resumenContratos({ id }))[0].fijado)).toBe(40);
  });

  it("valida los datos y marca vencido el contrato con saldo después del plazo", async () => {
    expect(await guardarContratoCereal({ numero: "", fecha: "x", toneladas: "-3" }, null, actor)).toMatchObject({ ok: false, errores: { numero: expect.any(String), fecha: expect.any(String), compradorId: expect.any(String), productoId: expect.any(String), toneladas: expect.any(String), aFijar: expect.any(String) } });
    const r = await guardarContratoCereal({ numero: "V", fecha: "2026-09-01", compradorId: String(c.cargill), productoId: String(c.soja), toneladas: "10", entregaHasta: "2026-10-31", aFijar: "SI" }, null, actor);
    expect(r.ok).toBe(true);
    expect((await resumenContratos({}, new Date("2026-11-20")))[0].estado).toBe("VENCIDO");
    expect(await prisma.auditoria.count({ where: { modulo: "planta" } })).toBeGreaterThan(0);
  });
});

describe("FB-232 etapa 2: valorización de la cosecha con los contratos", () => {
  it("las cosechas llenan los contratos del más viejo al más nuevo; a fijar y sin contrato van a la cotización; lo manual no se toca", async () => {
    const { valorizarCosechas } = await import("@/lib/planta/contratos");
    const camp = await prisma.campania.create({ data: { nombre: "2026/27" } });
    const campo = await prisma.campo.create({ data: { nombre: "La Quinta" } });
    const lote = await prisma.lote.create({ data: { nombre: "L1", campoId: campo.id } });
    const cultivo = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: { productoCargaId: c.soja }, create: { nombre: "Soja", productoCargaId: c.soja } });
    const s = await prisma.siembra.create({ data: { nombre: "Soja L1", campaniaId: camp.id, loteId: lote.id, cultivoId: cultivo.id, superficieSembrada: "100" } });
    const cos = (fecha: string, tn: string, precioTn?: string) => prisma.cosecha.create({ data: { siembraId: s.id, fecha: new Date(fecha), toneladas: tn, ...(precioTn ? { precioTn, ingreso: String(Number(tn) * Number(precioTn)) } : {}) } });
    const a = await contrato("A", "2026-09-01", "30");
    await contrato("B", "2026-09-05", "20");
    await agregarFijacion(a, { fecha: "2026-10-01", toneladas: "30", precio: "300", moneda: "USD" }, actor);
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR", fecha: new Date("2026-10-01"), valor: 1000, fuente: "MANUAL" },
      { tipo: "SOJA", fecha: new Date("2026-11-01"), valor: 400000, fuente: "MANUAL" },
      { tipo: "SOJA", fecha: new Date("2026-11-10"), valor: 420000, fuente: "MANUAL" },
    ] });
    const manual = await cos("2026-11-01", "10", "999");
    const c1 = await cos("2026-11-02", "20");
    const c2 = await cos("2026-11-11", "40");
    const r = await valorizarCosechas();
    expect(r).toEqual({ cambiadas: 2, sinCotizacion: 0 });
    const v = async (id: number) => { const x = await prisma.cosecha.findUniqueOrThrow({ where: { id } }); return [Number(x.precioTn), Number(x.ingreso), x.precioOrigen]; };
    expect(await v(manual.id)).toEqual([999, 9990, null]); // a mano: no se toca ni ocupa contrato
    expect(await v(c1.id)).toEqual([300000, 6000000, "CONTRATO"]); // 20 t de A a US$300 × $1000
    // c2: 10 t de A ($300.000) + 20 t de B a fijar + 10 t sin contrato, a la cotización del 10/11 ($420.000)
    expect(await v(c2.id)).toEqual([390000, 15600000, "CONTRATO"]);
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { id: c2.id } })).precioDetalle).toBe("10 t contrato A + 20 t contrato B (a fijar, cotización) + 10 t sin contrato (cotización)");
    // Otra vez: no cambia nada
    expect((await valorizarCosechas()).cambiadas).toBe(0);
    // Anular A: todo pasa a B y a cotización
    await anularContratoCereal(a, "x", actor);
    await valorizarCosechas();
    expect(await v(c1.id)).toEqual([400000, 8000000, "CONTRATO"]);
  });
});

describe("FB-249: precio fijo en el contrato o a fijar", () => {
  it("con precio fijo queda una sola fijación por todas las toneladas; no se fija aparte; pasar a «a fijar» la saca", async () => {
    const base = { numero: "PF-1", fecha: "2026-10-01", compradorId: String(c.cargill), productoId: String(c.soja), toneladas: "26,09" };
    expect(await guardarContratoCereal({ ...base, aFijar: "NO" }, null, actor)).toMatchObject({ ok: false, errores: { precio: expect.any(String) } });
    const r = await guardarContratoCereal({ ...base, aFijar: "NO", precio: "310", moneda: "USD" }, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    let fs = await prisma.fijacionContrato.findMany({ where: { contratoId: r.id } });
    expect(fs.map((f) => [t(f.toneladas), t(f.precio), f.moneda])).toEqual([[26.09, 310, "USD"]]);
    expect(await agregarFijacion(r.id, { fecha: "2026-10-05", toneladas: "1", precio: "300", moneda: "USD" }, actor)).toMatchObject({ ok: false });
    // Cambia las toneladas y el precio: se actualiza la única fijación
    await guardarContratoCereal({ ...base, toneladas: "30", aFijar: "NO", precio: "320000", moneda: "ARS" }, r.id, actor);
    fs = await prisma.fijacionContrato.findMany({ where: { contratoId: r.id } });
    expect(fs.map((f) => [t(f.toneladas), t(f.precio), f.moneda])).toEqual([[30, 320000, "ARS"]]);
    expect((await resumenContratos({ id: r.id }))[0].sinFijar.toNumber()).toBe(0);
    // Pasa a «a fijar»: queda sin precio y se fija en la ficha
    await guardarContratoCereal({ ...base, toneladas: "30", aFijar: "SI" }, r.id, actor);
    expect(await prisma.fijacionContrato.count({ where: { contratoId: r.id } })).toBe(0);
    expect(await agregarFijacion(r.id, { fecha: "2026-10-05", toneladas: "10", precio: "300", moneda: "USD" }, actor)).toEqual({ ok: true });
  });
});

describe("FB-250: las entregas se aplican primero a lo fijado", () => {
  it("primero lo fijado de todos los contratos (viejo → nuevo); después lo a fijar desde el primero con saldo", async () => {
    // Como en la pantalla: A 26 t todo fijado; B 290 t con 199 fijadas; C 5,87 t fijadas; D 46,45 t fijadas
    const a = await contrato("A", "2026-05-04", "26");
    const b = await contrato("B", "2026-05-14", "290");
    const cc = await contrato("C", "2026-05-20", "5");
    const dd = await contrato("D", "2026-06-15", "46");
    await agregarFijacion(a, { fecha: "2026-05-04", toneladas: "26", precio: "510", moneda: "USD" }, actor);
    await agregarFijacion(b, { fecha: "2026-05-14", toneladas: "199", precio: "533", moneda: "USD" }, actor);
    await agregarFijacion(cc, { fecha: "2026-05-20", toneladas: "5", precio: "519", moneda: "USD" }, actor);
    await agregarFijacion(dd, { fecha: "2026-06-15", toneladas: "46", precio: "542", moneda: "USD" }, actor);
    await egreso("2026-11-01", "30000");
    for (const [f, kg] of [["2026-11-02", "90000"], ["2026-11-03", "90000"], ["2026-11-04", "70000"]]) await egreso(f, kg); // 250 t más
    const pase = await comoAntes();
    expect(pase.diferencias).toEqual([]); // el pase deja todo como estaba (aunque un egreso caiga en 3 contratos)
    const r = Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]));
    // 280 t entregadas: fijado A 26 + B 199 + C 5 + D 46 = 276; las 4 que sobran van a lo a fijar de B (el primero con saldo)
    expect(r).toEqual({ A: 26, B: 203, C: 5, D: 46 });
    // FB-289: ya aplicados, no se vuelven a repartir solos aunque cambien las fijaciones
    await prisma.fijacionContrato.deleteMany();
    const r2 = Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]));
    expect(r2).toEqual({ A: 26, B: 203, C: 5, D: 46 });
  });
});

describe("FB-251: el egreso con N° de contrato va a ese contrato", () => {
  it("aunque haya contratos más viejos con saldo; si se completa, lo que sobra queda pendiente (FB-289) y se aplica a mano", async () => {
    const viejo = await contrato("901505215", "2026-05-04", "26");
    const nuevo = await contrato("901510446", "2026-05-14", "30");
    const e1 = await egreso("2026-10-02", "28000", { contrato: "0901-510446" }); // con guiones y cero adelante
    const e2 = await egreso("2026-10-03", "10000"); // sin contrato: queda pendiente
    const { porEgreso } = await asignarEntregas();
    // FB-397: el N° de contrato del egreso es referencia: no se aplica solo (se aplica al liquidar)
    expect(porEgreso.get(e1)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[null, 28]]);
    expect(await aplicarEgreso(e1, nuevo, actor)).toMatchObject({ ok: true });
    expect(porEgreso.get(e2)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[null, 10]]);
    const ap = await aplicarEgreso(e2, viejo, actor);
    expect(ap.ok && [t(ap.aplicado), t(ap.pendiente)]).toEqual([10, 0]);
    expect((await asignarEntregas()).porEgreso.get(e2)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[viejo, 10]]);
    expect((await aplicarEgreso(e2, viejo, actor)).ok).toBe(false); // ya aplicado ahí
    // Otro egreso al mismo contrato que se pasa: 2 t van ahí y el resto queda pendiente; se aplica el resto al viejo
    const e3 = await egreso("2026-10-04", "5000", { contrato: "901510446" });
    await aplicarEgreso(e3, nuevo, actor);
    expect((await asignarEntregas()).porEgreso.get(e3)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[nuevo, 2], [null, 3]]);
    await aplicarEgreso(e3, viejo, actor);
    expect((await asignarEntregas()).porEgreso.get(e3)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[nuevo, 2], [viejo, 3]]);
  });
});

describe("FB-252: cada entrega se aplica a la fijación que le toca, en orden", () => {
  it("la primera entrega a la primera fijación; cuando se completa, a la siguiente; lo que pasa, a fijar", async () => {
    const id = await contrato("901510446", "2026-05-14", "290");
    for (const [f, tns, p] of [["2026-11-02", "30", "552"], ["2026-11-03", "120", "535"], ["2026-11-05", "37,66", "508"], ["2026-11-06", "11,59", "550"]] as const)
      expect(await agregarFijacion(id, { fecha: f, toneladas: tns, precio: p, moneda: "USD" }, actor)).toEqual({ ok: true });
    for (const [f, kg] of [["2026-10-30", "2330"], ["2026-10-30", "29800"], ["2026-10-31", "33830"], ["2026-11-02", "28790"], ["2026-11-02", "30540"]] as const) await egreso(f, kg);
    await comoAntes();
    const [r] = await resumenContratos({ id });
    const ap = r.aplicacion.map((a) => a.partes.map((q) => [t(q.tn), q.precio ? t(q.precio) : null]));
    expect(ap).toEqual([
      [[2.33, 552]],
      [[27.67, 552], [2.13, 535]], // 30 t a 552: 2,33 + 27,67; el resto de esa entrega va a la segunda fijación
      [[33.83, 535]],
      [[28.79, 535]],
      [[30.54, 535]],
    ]);
    const fs = await prisma.fijacionContrato.findMany({ where: { contratoId: id }, orderBy: { fecha: "asc" } });
    expect(fs.map((f) => [t(r.porFijacion.get(f.id)!.entregado), t(r.porFijacion.get(f.id)!.falta)])).toEqual([[30, 0], [95.29, 24.71], [0, 37.66], [0, 11.59]]);
    expect(t(r.aplicacion[1].partes[0].importe!)).toBe(15273.84); // 27,67 t × US$ 552
  });
});

describe("FB-256: a quién se entrega y a qué contrato va lo que sobra", () => {
  it("lo que pasa del contrato va al contrato elegido para el excedente; contratos pendientes con su saldo", async () => {
    const a = await contrato("A", "2026-05-01", "10");
    const b = await contrato("B", "2026-05-02", "20");
    const cc = await contrato("C", "2026-05-03", "20");
    const e1 = await egreso("2026-10-01", "15000", { contrato: "A", contratoExcedente: "C", compradorId: String(c.cargill) });
    const { porEgreso } = await asignarEntregas();
    // FB-397: ya no se aplica solo (ni al contrato ni al del excedente): queda pendiente de liquidar
    expect(porEgreso.get(e1)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[null, 15]]);
    expect((await prisma.egresoPlanta.findUniqueOrThrow({ where: { id: e1 } })).compradorId).toBe(c.cargill);
    await aplicarEgreso(e1, a, actor); await aplicarEgreso(e1, cc, actor);
    // Pendientes: A cumplido no aparece; al editar el egreso, lo suyo vuelve a contar
    expect((await contratosPendientes()).map((x) => [x.numero, x.saldo])).toEqual([["B", 20], ["C", 15]]);
    expect((await contratosPendientes(e1)).map((x) => [x.numero, x.saldo])).toEqual([["A", 10], ["B", 20], ["C", 20]]);
    void b;
  });
});

describe("FB-259: cancelar el saldo de un contrato", () => {
  it("queda con lo entregado: no recibe más entregas, no figura como pendiente; se puede reabrir", async () => {
    const a = await contrato("A", "2026-05-01", "50");
    const b = await contrato("B", "2026-05-02", "50");
    await egreso("2026-10-01", "30000");
    await comoAntes();
    expect(await cancelarSaldo(a, "", actor)).toMatchObject({ ok: false });
    const r = await cancelarSaldo(a, "Acordado con el comprador", actor);
    expect(r.ok && t(r.toneladas)).toBe(20);
    let [ra] = await resumenContratos({ id: a });
    expect([t(ra.pactado), t(ra.pactadoOriginal), t(ra.cancelado), t(ra.saldo), ra.estado]).toEqual([30, 50, 20, 0, "SALDO_CANCELADO"]);
    // Una entrega nueva queda pendiente (FB-289); el A ya no la recibe (sin saldo), se aplica al B
    const e2 = await egreso("2026-10-05", "10000");
    expect(Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]))).toEqual({ A: 30, B: 0 });
    expect((await egresosPendientes())[0].opciones.map((o) => o.numero)).toEqual(["B"]);
    await aplicarEgreso(e2, b, actor);
    expect(Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]))).toEqual({ A: 30, B: 10 });
    expect((await contratosPendientes()).map((x) => x.numero)).toEqual(["B"]);
    expect(await reabrirSaldo(a, actor)).toEqual({ ok: true });
    [ra] = await resumenContratos({ id: a });
    expect([t(ra.entregado), ra.estado]).toEqual([30, "VIGENTE"]); // lo aplicado al B se queda en el B
  });
});

describe("FB-261: liquidaciones del comprador (gastos)", () => {
  it("guarda los gastos por concepto, suma en pesos (dólares con el dólar de la fecha) y se anula", async () => {
    const id = await contrato("L-1", "2026-05-01", "100");
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: new Date("2026-11-01"), valor: 1000, fuente: "MANUAL" } });
    expect(await guardarLiquidacion(id, { fecha: "2026-11-05" }, actor)).toMatchObject({ ok: false });
    expect(await guardarLiquidacion(id, { fecha: "2026-11-05", numero: "LQ-77", "gasto__SECADA": "150.000,50", "gasto__LABORATORIO": "12", "moneda__LABORATORIO": "USD", "gasto__COMISION_PLANTA": "-3" }, actor)).toMatchObject({ ok: false });
    expect(await guardarLiquidacion(id, { fecha: "2026-11-05", numero: "LQ-77", "gasto__SECADA": "150.000,50", "gasto__LABORATORIO": "12", "moneda__LABORATORIO": "USD", "gasto__COMISION_PLANTA": "80.000" }, actor)).toEqual({ ok: true });
    let g = (await gastosComprador([id])).get(id)!;
    expect(t(g.ars)).toBe(242000.5); // 150.000,50 + 80.000 (con punto de miles) + 12 × 1000
    const l = await prisma.liquidacionContrato.findFirstOrThrow({ include: { gastos: true } });
    expect(l.gastos.map((x) => [x.concepto, t(x.importe), x.moneda])).toEqual([["COMISION_PLANTA", 80000, "ARS"], ["LABORATORIO", 12, "USD"], ["SECADA", 150000.5, "ARS"]]); // FB-424: en el orden del detalle del comprador
    expect(await anularLiquidacion(l.id, "duplicada", actor)).toMatchObject({ ok: true });
    g = (await gastosComprador([id])).get(id)!;
    expect(g).toBeUndefined();
  });
});


describe("FB-289: egresos y liquidaciones independientes; los egresos se aplican a mano", () => {
  it("se liquida un contrato sin entregas; un egreso sin contrato queda pendiente y se aplica por partes, se quita y se reaplica", async () => {
    const { desaplicarEgreso } = await import("@/lib/planta/contratos");
    const { Decimal } = await import("decimal.js");
    const a = await contrato("A", "2026-05-01", "20");
    const b = await contrato("B", "2026-05-02", "50");
    // Liquidación sin ninguna entrega aplicada
    expect(await guardarLiquidacion(a, { fecha: "2026-10-01", numero: "L-1", toneladas: "20", precioTn: "300000", monedaPrecio: "ARS" }, actor)).toEqual({ ok: true });
    expect(t((await resumenContratos({ id: a }))[0].entregado)).toBe(0);
    // Egreso sin contrato: pendiente, con los contratos de soja con saldo como opciones (A y B)
    const e = await egreso("2026-10-02", "30000", { compradorId: String(c.cargill) });
    let p = await egresosPendientes();
    expect(p.map((x) => [x.numero, t(x.pendiente), x.opciones.map((o) => o.numero)])).toEqual([[1, 30, ["A", "B"]]]);
    // Aplico 12 t al A; después el resto al B
    expect(await aplicarEgreso(e, a, actor, new Decimal(12))).toMatchObject({ ok: true });
    p = await egresosPendientes();
    expect([t(p[0].pendiente), p[0].aplicadoA.map((x) => [x.numero, t(x.tn)])]).toEqual([18, [["A", 12]]]);
    expect(await aplicarEgreso(e, b, actor)).toMatchObject({ ok: true });
    expect(await egresosPendientes()).toEqual([]);
    expect(Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]))).toEqual({ A: 12, B: 18 });
    // Quitar del A: esas 12 t vuelven a quedar pendientes
    expect(await desaplicarEgreso(e, a, actor)).toEqual({ ok: true });
    expect((await egresosPendientes()).map((x) => t(x.pendiente))).toEqual([12]);
    expect(await desaplicarEgreso(e, a, actor)).toMatchObject({ ok: false });
    expect(await aplicarEgreso(e, b, actor)).toMatchObject({ ok: true }); // al B le quedaban 32 t: entran las 12
    expect(Object.fromEntries((await resumenContratos()).map((x) => [x.numero, t(x.entregado)]))).toEqual({ A: 0, B: 30 });
    // FB-395: desaplicar varios egresos a la vez (de todos sus contratos)
    const { desaplicarEgresos } = await import("@/lib/planta/contratos");
    expect(await desaplicarEgresos([e], actor)).toEqual({ egresos: 1, aplicaciones: 1, liquidadas: 0 });
    expect((await egresosPendientes()).map((x) => t(x.pendiente))).toEqual([30]);
    expect(await desaplicarEgresos([e], actor)).toEqual({ egresos: 0, aplicaciones: 0, liquidadas: 0 });
    expect(await aplicarEgreso(e, b, actor)).toMatchObject({ ok: true });
    // Un egreso de un tercero no se aplica a contratos
    const e3 = await egreso("2026-10-03", "1000", { titularId: String(c.wag) });
    expect(await aplicarEgreso(e3, b, actor)).toMatchObject({ ok: false });
  });

  it("FB-397: al cargar el egreso con N° de contrato NO se aplica: queda pendiente de liquidar", async () => {
    await contrato("A", "2026-05-01", "10");
    const e = await egreso("2026-10-02", "15000", { contrato: "A" });
    expect((await asignarEntregas()).porEgreso.get(e)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[null, 15]]);
    expect(await guardarEgreso({ fecha: "2026-10-02", productoId: String(c.soja), titularId: String(c.cf), kgNetos: "15000", kgAplicados: "14000", directo: "1", silos: {}, contrato: "A" }, e, actor)).toMatchObject({ ok: true });
    expect((await asignarEntregas()).porEgreso.get(e)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[null, 14]]);
  });
});

describe("FB-397: los egresos se aplican al liquidar, eligiendo las CTG", () => {
  it("una CTG se reparte entre dos contratos; lo liquidado no se puede quitar; anular la liquidación la libera", async () => {
    const { ctgPendientesLiquidar, desaplicarEgreso, desaplicarEgresos } = await import("@/lib/planta/contratos");
    const a = await contrato("A", "2026-05-01", "20");
    const b = await contrato("B", "2026-05-02", "50");
    const e1 = await egreso("2026-10-01", "15000", { compradorId: String(c.cargill) });
    const e2 = await egreso("2026-10-02", "12000", { compradorId: String(c.cargill) });
    let p = await ctgPendientesLiquidar(c.soja, c.cargill);
    expect(p.map((x) => [x.id, t(x.pendiente), x.mismoComprador])).toEqual([[e1, 15, true], [e2, 12, true]]);
    // Más de lo que le queda al contrato: no
    expect(await guardarLiquidacion(a, { fecha: "2026-11-01", precioTn: "300", monedaPrecio: "ARS", [`ctg__${e1}`]: "15", [`ctg__${e2}`]: "12" }, actor)).toMatchObject({ ok: false, error: /quedan 20 t/ });
    // A: toda la e1 y 5 t de la e2 (sin toneladas: se toma la suma)
    expect(await guardarLiquidacion(a, { fecha: "2026-11-01", numero: "LA", precioTn: "300", monedaPrecio: "ARS", [`ctg__${e1}`]: "15", [`ctg__${e2}`]: "5" }, actor)).toEqual({ ok: true });
    const la = await prisma.liquidacionContrato.findFirstOrThrow({ where: { contratoId: a }, include: { aplicaciones: true } });
    expect([t(la.toneladas!), t(la.importeBruto!), la.aplicaciones.length]).toEqual([20, 6000, 2]);
    p = await ctgPendientesLiquidar(c.soja, c.cargill);
    expect(p.map((x) => [x.id, t(x.pendiente)])).toEqual([[e2, 7]]);
    // El resto de la e2, al B
    expect(await guardarLiquidacion(b, { fecha: "2026-11-02", precioTn: "310", monedaPrecio: "ARS", [`ctg__${e2}`]: "8" }, actor)).toMatchObject({ ok: false, error: /7 t pendientes/ });
    expect(await guardarLiquidacion(b, { fecha: "2026-11-02", precioTn: "310", monedaPrecio: "ARS", [`ctg__${e2}`]: "7" }, actor)).toEqual({ ok: true });
    expect((await asignarEntregas()).porEgreso.get(e2)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[a, 5], [b, 7]]);
    expect(await ctgPendientesLiquidar(c.soja)).toEqual([]);
    // Liquidado: no se quita a mano ni en masa
    expect(await desaplicarEgreso(e1, a, actor)).toMatchObject({ ok: false, error: /anulá la liquidación/ });
    expect(await desaplicarEgresos([e1, e2], actor)).toEqual({ egresos: 0, aplicaciones: 0, liquidadas: 3 });
    // Anular la liquidación del A: sus CTG vuelven a quedar pendientes
    expect(await anularLiquidacion(la.id, "mal cargada", actor)).toMatchObject({ ok: true });
    p = await ctgPendientesLiquidar(c.soja, c.cargill);
    expect(p.map((x) => [x.id, t(x.pendiente)])).toEqual([[e1, 15], [e2, 5]]);
  });
});

describe("FB-290: resumen por comprador y cereal", () => {
  it("entregado, aplicado, pendiente de aplicar, saldo, liquidado y pendiente de liquidar", async () => {
    const { resumenPorComprador } = await import("@/lib/planta/contratos");
    const a = await contrato("A", "2026-05-01", "40"); // Cargill, soja
    await contrato("M", "2026-05-01", "10", c.maiz); // Cargill, maíz
    const e1 = await egreso("2026-10-01", "30000", { compradorId: String(c.cargill) });
    await egreso("2026-10-02", "20000", { compradorId: String(c.cargill) }); // queda pendiente
    await egreso("2026-10-03", "5000"); // sin comprador
    await aplicarEgreso(e1, a, actor);
    expect(await guardarLiquidacion(a, { fecha: "2026-10-10", toneladas: "25", precioTn: "300000", monedaPrecio: "ARS" }, actor)).toEqual({ ok: true });
    const r = (await resumenPorComprador()).map((f) => [f.cereal, f.comprador, t(f.pactado), t(f.entregado), t(f.aplicado), t(f.pendienteAplicar), t(f.saldo), t(f.liquidado), t(f.liquidadoArs), t(f.pendienteLiquidar)]);
    expect(r).toEqual([
      ["Maíz", "Cargill", 10, 0, 0, 0, 10, 0, 0, 0],
      ["Soja", "Cargill", 40, 50, 30, 20, 10, 25, 7500000, 25],
      ["Soja", "Sin comprador cargado", 0, 5, 0, 5, 0, 0, 0, 5],
    ]);
  });
});

describe("FB-291: lo entregado sin liquidar y sin precio se valoriza al promedio ponderado de los contratos", () => {
  it("liquidación a su precio + pendiente de aplicar al ponderado; sin entregas pendientes, como antes", async () => {
    const { asignacionCosechas } = await import("@/lib/planta/contratos");
    const camp = await prisma.campania.create({ data: { nombre: "2026/27" } });
    const campo = await prisma.campo.create({ data: { nombre: "La Quinta" } });
    const lote = await prisma.lote.create({ data: { nombre: "L1", campoId: campo.id } });
    const cultivo = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: { productoCargaId: c.soja }, create: { nombre: "Soja", productoCargaId: c.soja } });
    const s = await prisma.siembra.create({ data: { nombre: "Soja L1", campaniaId: camp.id, loteId: lote.id, cultivoId: cultivo.id, superficieSembrada: "100" } });
    const a = await contrato("A", "2026-09-01", "30");
    const b = await contrato("B", "2026-09-05", "10");
    // Fijado: A 30 t a $300.000 y B 10 t a $340.000 → ponderado (30×300.000 + 10×340.000) / 40 = $310.000
    await agregarFijacion(a, { fecha: "2026-10-01", toneladas: "30", precio: "300000", moneda: "ARS" }, actor);
    await agregarFijacion(b, { fecha: "2026-10-01", toneladas: "10", precio: "340000", moneda: "ARS" }, actor);
    await prisma.cotizacion.create({ data: { tipo: "SOJA", fecha: new Date("2026-11-01"), valor: 400000, fuente: "MANUAL" } });
    const cos = await prisma.cosecha.create({ data: { siembraId: s.id, fecha: new Date("2026-11-01"), toneladas: "60" } });
    // 20 t aplicadas al A y liquidadas a $320.000; 15 t entregadas sin aplicar a ningún contrato
    const e1 = await egreso("2026-11-02", "20000");
    await aplicarEgreso(e1, a, actor);
    expect(await guardarLiquidacion(a, { fecha: "2026-11-05", toneladas: "20", precioTn: "320000", monedaPrecio: "ARS" }, actor)).toEqual({ ok: true });
    await egreso("2026-11-03", "15000");
    const { porCosecha } = await asignacionCosechas();
    const partes = porCosecha.get(cos.id)!.partes.map((p) => [p.numero, t(p.tn), t(p.precio!), p.origen ?? null]);
    expect(partes).toEqual([
      ["A", 20, 320000, "LIQUIDACION"], // lo liquidado
      ["A", 10, 300000, null], // el resto del A, a lo fijado
      ["B", 10, 340000, null], // el B fijado
      [null, 15, 310000, "PONDERADO"], // lo entregado sin aplicar: promedio ponderado
      [null, 5, 400000, null], // lo que no se entregó, a cotización
    ]);
  });
});

describe("FB-405: lo aplicado sin liquidar (antes de FB-397) también está pendiente de liquidar", () => {
  it("aparece con los kg y, al liquidarla, la aplicación vieja se reemplaza", async () => {
    const { ctgPendientesLiquidar } = await import("@/lib/planta/contratos");
    const a = await contrato("A", "2026-05-01", "50");
    const b = await contrato("B", "2026-05-02", "50");
    const e1 = await egreso("2026-10-01", "20000"); // sin comprador
    await aplicarEgreso(e1, b, actor); // aplicación vieja, sin liquidación
    const p = await ctgPendientesLiquidar(c.soja, c.cargill);
    expect(p.map((x) => [x.id, t(x.pendiente), x.sinComprador, x.kgNetos, x.aplicadaSinLiquidar])).toEqual([[e1, 20, true, 20000, ["B"]]]);
    expect(await guardarLiquidacion(a, { fecha: "2026-11-01", precioTn: "300", monedaPrecio: "ARS", [`ctg__${e1}`]: "20" }, actor)).toEqual({ ok: true });
    expect((await asignarEntregas()).porEgreso.get(e1)!.map((x) => [x.contratoId, t(x.tn)])).toEqual([[a, 20]]);
    expect(await ctgPendientesLiquidar(c.soja)).toEqual([]);
  });
});

describe("FB-407: egresos valorizados (liquidado a su precio; pendiente al promedio de los contratos)", () => {
  it("promedio ponderado de lo fijado y cada egreso con su precio", async () => {
    const { egresosValorizados } = await import("@/lib/planta/contratos");
    const a = await contrato("A", "2026-05-01", "20");
    const b = await contrato("B", "2026-05-02", "40");
    await agregarFijacion(a, { fecha: "2026-06-01", toneladas: "20", precio: "300000", moneda: "ARS" }, actor);
    await agregarFijacion(b, { fecha: "2026-06-01", toneladas: "40", precio: "330000", moneda: "ARS" }, actor); // ponderado: 320.000
    const e1 = await egreso("2026-10-01", "20000", { kgAplicados: "20000" } as never);
    const e2 = await egreso("2026-10-02", "10500", { kgAplicados: "10000" } as never);
    expect(await guardarLiquidacion(a, { fecha: "2026-11-01", precioTn: "310000", monedaPrecio: "ARS", [`ctg__${e1}`]: "20" }, actor)).toEqual({ ok: true });
    const r = await egresosValorizados(new Map([[c.soja, new Date("2026-09-01T00:00:00Z")]]));
    expect(r.map((e) => [e.id, t(e.tn), t(e.valor), e.partes.map((p) => p.origen.split(":")[0])])).toEqual([
      [e1, 20, 6200000, ["Liquidado (contrato A)"]],
      [e2, 10, 3200000, ["Pendiente de liquidar"]],
    ]);
  });
});
