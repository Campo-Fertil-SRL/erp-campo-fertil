// FB-172 a FB-174: prioridad de carga y estados de las unidades, dólar divisa BNA, historial de precios de planta y
// km del GPS sin viaje.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, type EntradaViaje } from "@/lib/viajes/servicio";
import { estadoEquipoDeViaje } from "@/lib/viajes/calculos";
import { guardarPrioridades } from "@/lib/flota/prioridad";
import { interpretarDivisaBna, interpretarHistoricoBna, interpretarIndiceNovillo, TablaCotizaciones } from "@/lib/cotizaciones";
import { preciosPara } from "@/lib/planta/servicio";
import { confirmarImportacionKm, prepararImportacionKm } from "@/lib/flota/kmMensual";
import { kmSinViaje } from "@/lib/flota/kmSinViaje";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  const tc = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const tt = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Semirremolque tolva" } });
  const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
  ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Acopio SA" } })).id;
  ctx.o = (await prisma.lugar.create({ data: { nombre: "Base" } })).id;
  ctx.d = (await prisma.lugar.create({ data: { nombre: "Puerto" } })).id;
  ctx.soja = (await prisma.productoCarga.findUniqueOrThrow({ where: { nombre: "Soja" } })).id;
  ctx.chofer = (await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456" } })).id;
  for (const n of [1, 2, 3]) {
    const c = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tc.id, interno: `C-0${n}`, patente: `AB12${n}CD`, estadoId: disp.id } });
    const a = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tt.id, interno: `A-0${n}`, patente: `AA${n}${n}${n}AA`, estadoId: disp.id } });
    ctx[`c${n}`] = c.id; ctx[`a${n}`] = a.id;
    ctx[`u${n}`] = (await prisma.unidad.create({ data: { nombre: `Equipo ${n}`, camionId: c.id, acopladoId: a.id, prioridadCarga: n } })).id;
  }
});

const viaje = (o: Partial<EntradaViaje> = {}): EntradaViaje => ({
  fecha: "2026-09-20", clienteId: String(ctx.cli), origenId: String(ctx.o), destinoId: String(ctx.d), productoId: String(ctx.soja),
  unidadId: String(ctx.u1), choferId: String(ctx.chofer), tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "18000", ...o,
});
const prioridades = async () => (await prisma.unidad.findMany({ orderBy: { id: "asc" } })).map((u) => u.prioridadCarga);
const estado = async (id: number) => (await prisma.equipo.findUniqueOrThrow({ where: { id }, include: { estado: true } })).estado.nombre;

describe("FB-172: estado y prioridad de carga de las unidades", () => {
  it("estado del equipo según el viaje: En viaje, Cargado con toneladas de origen, Descargando y Disponible", () => {
    expect(estadoEquipoDeViaje("ASIGNADO", null)).toBe("En viaje");
    expect(estadoEquipoDeViaje("EN_VIAJE", "30")).toBe("Cargado");
    expect(estadoEquipoDeViaje("DESCARGANDO", "30")).toBe("Descargando");
    expect(estadoEquipoDeViaje("FINALIZADO", "30")).toBe("Disponible");
    expect(estadoEquipoDeViaje("RETORNANDO", "30")).toBe("Disponible");
    expect(estadoEquipoDeViaje("PENDIENTE", null)).toBeNull();
  });

  it("al cargarle un viaje pierde la prioridad y las demás suben; al terminar la descarga va al final", async () => {
    const r = await guardarViaje(viaje(), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await estado(ctx.c1)).toBe("En viaje");
    expect(await prioridades()).toEqual([null, 1, 2]);
    // Con las toneladas de origen pasa a «Cargado»
    const r2 = await guardarViaje(viaje({ toneladas: "30" }), r.id, actor);
    if (!r2.ok) throw new Error(JSON.stringify(r2));
    expect(await estado(ctx.c1)).toBe("Cargado");
    // Con la descarga completa el viaje se finaliza y la unidad queda Disponible, última en la fila
    const r3 = await guardarViaje(viaje({ toneladas: "30", toneladasDestino: "29.8" }), r.id, actor);
    if (!r3.ok) throw new Error(JSON.stringify(r3));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("FINALIZADO");
    expect(await estado(ctx.c1)).toBe("Disponible");
    expect(await prioridades()).toEqual([3, 1, 2]);
  });

  it("guardar prioridades: quedan correlativas, vacío = sin prioridad, empate primero la que se movió", async () => {
    await guardarPrioridades([{ unidadId: ctx.u3, prioridad: 1 }, { unidadId: ctx.u2, prioridad: null }], actor);
    expect(await prioridades()).toEqual([2, null, 1]);
    await guardarPrioridades([{ unidadId: ctx.u2, prioridad: 9 }], actor);
    expect(await prioridades()).toEqual([2, 3, 1]);
    expect(await prisma.auditoria.count({ where: { operacion: "PRIORIDAD_CARGA" } })).toBe(2);
  });
});

describe("FB-173: dólar divisa BNA e historial de precios de planta", () => {
  it("lee el dólar divisa venta de la página del Banco Nación", () => {
    const html = `<div id="billetes"><table><tr><td>Dolar U.S.A</td><td>1.000,00</td><td>1.050,00</td></tr></table></div>
      <div class="tab-pane" id="divisas"><table class="table cotizacion"><thead><tr><th class="fechaCot">7/11/2026</th><th>Compra</th><th>Venta</th></tr></thead>
      <tbody><tr><td class="tit">Dolar U.S.A</td><td>1.410,0000</td><td>1.420,5000</td></tr><tr><td class="tit">Euro</td><td>1.600,00</td><td>1.650,00</td></tr></tbody></table></div>`;
    const r = interpretarDivisaBna(html);
    expect([r.fecha.toISOString().slice(0, 10), r.valor.toString()]).toEqual(["2026-11-07", "1420.5"]);
    expect(() => interpretarDivisaBna("<html>sin tabla</html>")).toThrow(/divisas/);
  });

  it("FB-177: histórico del Banco Nación: una fila por día (con o sin fecha en la fila)", () => {
    const pedida = new Date("2026-11-10T00:00:00Z");
    const html = `<table><tr><th>Monedas</th><th>Compra</th><th>Venta</th><th>Fecha</th></tr>
      <tr><td>Dolar U.S.A</td><td>1405,0000</td><td>1415,0000</td><td>6/11/2026</td></tr>
      <tr><td>Dolar U.S.A</td><td>1410,0000</td><td>1420,0000</td><td>7/11/2026</td></tr>
      <tr><td>Euro</td><td>1600,00</td><td>1650,00</td><td>7/11/2026</td></tr></table>`;
    expect(interpretarHistoricoBna(html, pedida).map((f) => [f.fecha.toISOString().slice(0, 10), f.valor.toString()])).toEqual([["2026-11-06", "1415"], ["2026-11-07", "1420"]]);
    expect(interpretarHistoricoBna("<td>Dolar U.S.A</td><td>1.410,00</td><td>1.421,50</td>", pedida).map((f) => f.valor.toString())).toEqual(["1421.5"]);
    expect(interpretarHistoricoBna("<td>Dolar U.S.A</td><td>1.410,00</td><td>1.421,50</td>", pedida, "compra").map((f) => f.valor.toString())).toEqual(["1410"]); // FB-425
    expect(() => interpretarHistoricoBna("<p>nada</p>", pedida)).toThrow();
    // Como la tabla del Banco Nación («La cotizaciones más cercanas…»): Monedas | Compra | Venta | Fecha
    const bna = `<table><tr><th>Monedas</th><th>Compra</th><th>Venta</th><th>Fecha</th></tr><tr><td>Dolar U.S.A</td><td>1525.0000</td><td>1534.0000</td><td>30/10/2026</td></tr></table>`;
    expect(interpretarHistoricoBna(bna, new Date("2026-10-31T00:00:00Z")).map((f) => [f.fecha.toISOString().slice(0, 10), f.valor.toString()])).toEqual([["2026-10-30", "1534"]]);
    // FB-199: respuesta real del servidor (idMoneda=55): varias filas, con el código de la página alrededor
    const real = `<script>$.datepicker.regional['es'] = { dateFormat: 'dd/mm/yy' };</script><table><tr><td>Dolar U.S.A</td><td>1530.0000</td><td class="dest">1539.0000</td><td>29/10/2026</td></tr><tr><td>Dolar U.S.A</td><td>1525.0000</td><td>1534.0000</td><td>30/10/2026</td></tr></table>`;
    expect(interpretarHistoricoBna(real, new Date("2026-10-30T00:00:00Z")).map((f) => [f.fecha.toISOString().slice(0, 10), f.valor.toString()])).toEqual([["2026-10-29", "1539"], ["2026-10-30", "1534"]]);
  });

  it("FB-177/192: planta toma el divisa BNA del último día anterior al ingreso (solo divisa)", async () => {
    const { guardarIngreso } = await import("@/lib/planta/servicio");
    const soja = (await prisma.productoCarga.findUniqueOrThrow({ where: { nombre: "Soja" } })).id;
    const prod = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
    const silo = (await prisma.siloPlanta.create({ data: { nombre: "Silo 1" } })).id;
    const ent = (fecha: string) => ({ fecha, productoId: String(soja), productorId: String(prod), operacion: "ACOPIO", kgSinMerma: "30000", mermaKg: "0", precioParitaria: "3", tipoCambio: "", siloId: String(silo) });
    const f = (t: string) => new Date(`${t}T00:00:00Z`);
    await prisma.cotizacion.createMany({ data: [{ tipo: "DOLAR_DIVISA", fecha: f("2026-11-05"), valor: "1400", fuente: "BNA" }, { tipo: "DOLAR_DIVISA", fecha: f("2026-11-09"), valor: "1420", fuente: "BNA" }] });
    const tc = async (fecha: string) => { const r = await guardarIngreso(ent(fecha) as never, null, actor); if (!r.ok) throw new Error(JSON.stringify(r.errores)); return (await prisma.ingresoPlanta.findUniqueOrThrow({ where: { id: r.id } })).tipoCambio?.toString(); };
    expect(await tc("2026-11-10")).toBe("1420");
    expect(await tc("2026-11-06")).toBe("1400");
    // Sin ningún divisa anterior no propone nada: pide cargarlo
    expect(await guardarIngreso(ent("2026-11-01") as never, null, actor)).toMatchObject({ ok: false, errores: { tipoCambio: expect.any(String) } });
  });

  it("FB-191: índice novillo del mes (fila «Totales» del MAG), con fecha del último día del mes", () => {
    const fila = (f: string, cab: string, imp: string, ind: string) => `<tr><td>${f}</td><td>${cab}</td><td>${imp}</td><td>${ind}</td><td><div class="barra"></div></td></tr>`;
    const html = `<table><tr><th>Fecha</th><th>Cabezas</th><th>Importe</th><th>Índice</th></tr>
      ${fila("Vi 23/10/2026", "2.851", "4.550.395.300,00", "- *")}${fila("Ma 27/10/2026", "4.980", "8.044.559.900,00", "4.312,391")}
      ${fila("Ju 29/10/2026", "73", "", "- *")}${fila("Vi 30/10/2026", "3.791", "6.159.036.000,00", "4.151,250")}
      <tr><td>Totales</td><td>80.045</td><td>131.340.085.900,00</td><td>4.186,564</td></tr></table>`;
    const r = interpretarIndiceNovillo(html);
    expect([r.fecha.toISOString().slice(0, 10), r.valor.toString()]).toEqual(["2026-10-31", "4186.564"]);
    expect(() => interpretarIndiceNovillo("<p>sin tabla 01/10/2026</p>")).toThrow(/Totales/);
    // FB-222: el día de hoy sin cerrar trae «NAN» en Totales
    expect(() => interpretarIndiceNovillo("<tr><td>Mi 18/11/2026</td><td>3.985</td><td>3.725.162.600,00</td><td>Falta Cerrar</td></tr><tr><td>Totales</td><td>3.985</td><td>3.725.162.600,00</td><td>NAN</td></tr>")).toThrow(/no cerró/);
    // Un pago de noviembre se valúa con el índice de octubre (mensual: no exige uno del mismo día)
    const t = new TablaCotizaciones([{ tipo: "CARNE", fecha: r.fecha, valor: r.valor }]);
    expect(t.exacta("CARNE", "2026-11-20")).toMatchObject({ valor: r.valor });
    expect(t.exacta("CARNE", "2027-01-15")).toHaveProperty("error");
  });

  it("precio vigente según la fecha («desde») y el de Campo Fértil aparte", async () => {
    const cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
    const otro = (await prisma.cliente.create({ data: { razonSocial: "Wagner" } })).id;
    const f = (t: string) => new Date(`${t}T00:00:00Z`);
    await prisma.precioServicioPlanta.createMany({ data: [
      { servicio: "PARITARIA", precioUsd: "3", desde: f("2026-01-01") },
      { servicio: "PARITARIA", precioUsd: "3.5", desde: f("2026-10-01") },
      { servicio: "PARITARIA", clienteId: cf, precioUsd: "2.8", desde: f("2026-10-15") },
    ] });
    expect((await preciosPara(otro, prisma, f("2026-09-30"))).PARITARIA).toBe("3");
    expect((await preciosPara(otro, prisma, f("2026-10-20"))).PARITARIA).toBe("3.5");
    expect((await preciosPara(cf, prisma, f("2026-10-10"))).PARITARIA).toBe("3.5");
    expect((await preciosPara(cf, prisma, f("2026-10-20"))).PARITARIA).toBe("2.8");
  });
});

describe("FB-174: km del GPS sin viaje", () => {
  it("guarda el detalle diario del informe y marca los días con km y sin viaje", async () => {
    const csv = [["Fecha", "Camión", "Km"], ["01/09/2026", "AB121CD", "120,5"], ["02/09/2026", "AB121CD", "300"], ["03/09/2026", "AB121CD", "250"], ["05/09/2026", "AB121CD", "10"], ["06/09/2026", "AB121CD", "80"]];
    const p = await prepararImportacionKm(csv);
    expect(p.filas).toHaveLength(1);
    expect(p.filas[0].diario?.map((d) => d.fecha)).toEqual(["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-05", "2026-09-06"]);
    const r = await confirmarImportacionKm(p.filas, actor);
    expect(r.ok).toBe(true);
    expect(await prisma.kmDiarioEquipo.count()).toBe(5);
    // Viaje el 2/9 de 280 km (ida) que vuelve vacío: explica el 2 y el 3 (día siguiente)
    const v = await guardarViaje(viaje({ fecha: "2026-09-02", kmReales: "280" }), null, actor);
    if (!v.ok) throw new Error(JSON.stringify(v));
    const k = await kmSinViaje("2026-09", "2026-09", ctx.c1);
    expect(k.meses).toHaveLength(1);
    expect(k.meses[0]).toMatchObject({ kmGps: 761, viajes: 1, conDetalle: true });
    expect(k.dias.map((d) => [d.fecha, d.revisar])).toEqual([["2026-09-01", "sin_viaje"], ["2026-09-02", null], ["2026-09-03", "dia_anterior"], ["2026-09-05", null], ["2026-09-06", "sin_viaje"]]);
    // Reimportar el mes como total sin días borra el detalle
    const p2 = await prepararImportacionKm([["Mes", "Camión", "Km"], ["09/2026", "AB121CD", "760"]]);
    expect((await confirmarImportacionKm(p2.filas, actor)).ok).toBe(true);
    expect(await prisma.kmDiarioEquipo.count()).toBe(0);
  });
});

describe("FB-222: índice novillo de un mes pedido al formulario del MAG", () => {
  it("pide del 1 al último día del mes (el actual, hasta hoy) por POST y guarda con fecha de fin de mes", async () => {
    const { traerNovilloMes } = await import("@/lib/cotizaciones");
    const original = globalThis.fetch;
    const pedidos: string[] = [];
    globalThis.fetch = (async (_u: string, o: RequestInit) => {
      pedidos.push(String(o.body));
      return new Response("<tr><td>Vi 30/10/2026</td><td>3.791</td><td>6.159.036.000,00</td><td>4.151,250</td></tr><tr><td>Totales</td><td>80.045</td><td>131.340.085.900,00</td><td>4.186,564</td></tr>", { status: 200 });
    }) as typeof fetch;
    try {
      const r = await traerNovilloMes(2026, 10, new Date("2026-11-18T12:00:00Z"));
      expect([r.fecha.toISOString().slice(0, 10), r.valor.toString()]).toEqual(["2026-10-31", "4186.564"]);
      await traerNovilloMes(2026, 11, new Date("2026-11-18T12:00:00Z"));
    } finally { globalThis.fetch = original; }
    expect(pedidos[0]).toContain("txtFechaIni=01%2F10%2F2026"); expect(pedidos[0]).toContain("txtFechaFin=31%2F10%2F2026");
    expect(pedidos[1]).toContain("txtFechaFin=18%2F11%2F2026");
  });
});

describe("FB-223: pizarra de días anteriores (consulta de la Bolsa)", () => {
  it("lee los datos del gráfico de la página (fecha y $/t) y arma la consulta de cada cereal", async () => {
    const { interpretarPizarraHistorica, fuentePizarraHistorica } = await import("@/lib/cotizaciones");
    const html = `<script>{"x":1,"app_prices":{"show_usd":null,"plot":{"type":"pizarra","precision":"day","average":null,"data":[{"x":"2026-10-30","y":312500,"y_usd":204.92},{"x":"2026-10-29","y":null}],"days":2}},"language":"es"}</script>`;
    const r = interpretarPizarraHistorica(html);
    expect(r.map((f) => [f.fecha.toISOString().slice(0, 10), f.valor.toString()])).toEqual([["2026-10-30", "312500"]]);
    expect(() => interpretarPizarraHistorica("<html>sin datos</html>")).toThrow(/precios/);
    expect(fuentePizarraHistorica("SOJA", new Date("2026-10-30T00:00:00Z"), new Date("2026-10-31T00:00:00Z"))).toContain("product=13&type=any&date_start=2026-10-30&date_end=2026-10-31");
  });
});

describe("FB-224: índice novillo día a día y el del mes («Totales»)", () => {
  it("toma cada día con índice (no «- *» ni «Falta Cerrar») y el promedio de Totales", async () => {
    const { interpretarNovilloDias } = await import("@/lib/cotizaciones");
    const f = (d: string, c: string, i: string, ind: string) => `<tr><td>${d}</td><td>${c}</td><td>${i}</td><td>${ind}</td><td></td></tr>`;
    const html = `<table>${f("Vi 06/11/2026", "4.792", "7.424.923.150,00", "4.230,476")}${f("Mi 11/11/2026", "3.120", "4.521.124.300,00", "- *")}${f("Ma 17/11/2026", "10.286", "16.201.900.250,00", "4.125,865")}${f("Mi 18/11/2026", "3.985", "4.298.343.300,00", "Falta Cerrar")}
      <tr><td>Totales</td><td>53.980</td><td>84.894.886.150,00</td><td>4.196,422</td></tr></table>`;
    expect(interpretarNovilloDias(html).map((x) => [x.fecha.toISOString().slice(0, 10), x.valor.toString()])).toEqual([["2026-11-06", "4230.476"], ["2026-11-17", "4125.865"]]);
    expect(interpretarIndiceNovillo(html).valor.toString()).toBe("4196.422");
  });
});

describe("FB-225: el mes en curso no se toma como índice del mes", () => {
  it("con octubre y noviembre (en curso) guarda el de octubre y de noviembre solo los días", async () => {
    const { prisma } = await import("@/lib/db");
    const { limpiar } = await import("./helpers");
    const { traerNovilloRango } = await import("@/lib/cotizaciones");
    await limpiar(); await prisma.cotizacion.deleteMany({ where: { tipo: { in: ["CARNE", "CARNE_DIA"] } } });
    const original = globalThis.fetch;
    globalThis.fetch = (async (_u: string, o: RequestInit) => {
      const oct = String(o.body).includes("%2F10%2F2026");
      const html = oct
        ? "<tr><td>Vi 30/10/2026</td><td>3.791</td><td>6.159.036.000,00</td><td>4.151,250</td></tr><tr><td>Totales</td><td>80.045</td><td>131.340.085.900,00</td><td>4.186,564</td></tr>"
        : "<tr><td>Ma 17/11/2026</td><td>10.286</td><td>16.201.900.250,00</td><td>4.125,865</td></tr><tr><td>Totales</td><td>53.980</td><td>84.894.886.150,00</td><td>4.196,422</td></tr>";
      return new Response(html, { status: 200 });
    }) as typeof fetch;
    let r;
    try { r = await traerNovilloRango(new Date("2026-10-01T00:00:00Z"), new Date("2026-11-18T00:00:00Z"), new Date("2026-11-18T12:00:00Z")); } finally { globalThis.fetch = original; }
    expect(r.textos.join(" | ")).toMatch(/11\/2026: en curso/);
    const mes = await prisma.cotizacion.findMany({ where: { tipo: "CARNE" } });
    expect(mes.map((c) => [c.fecha.toISOString().slice(0, 10), c.valor.toString()])).toEqual([["2026-10-31", "4186.564"]]);
    expect(await prisma.cotizacion.count({ where: { tipo: "CARNE_DIA" } })).toBe(2);
  });
});
