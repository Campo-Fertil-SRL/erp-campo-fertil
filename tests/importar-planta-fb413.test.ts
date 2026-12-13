import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { confirmarImportacionPlanta, ctgSinViaje, leerPlanillaPlanta, prepararImportacionPlanta } from "@/lib/planta/importarPlanta";
import { adminId, limpiar } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
describe("FB-413: importación masiva de la planilla de planta", () => {
  let u = 0;
  beforeEach(async () => { await limpiar(); u = await adminId(); });

  async function base() {
    const trigo = await prisma.productoCarga.upsert({ where: { nombre: "Trigo" }, update: { esCereal: true }, create: { nombre: "Trigo", esCereal: true } });
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", interno: true } });
    const cargill = await prisma.cliente.create({ data: { razonSocial: "CARGILL" } });
    const campo = await prisma.campo.create({ data: { nombre: "Jorge" } as never });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "Jorge 1" } as never });
    const silo = await prisma.siloPlanta.create({ data: { nombre: "Silo 2" } });
    await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: d("2026-10-01"), valor: "1500", fuente: "MANUAL" } });
    const [o, de] = [await prisma.lugar.create({ data: { nombre: "O" } }), await prisma.lugar.create({ data: { nombre: "Planta" } })];
    const v = await prisma.viaje.create({ data: { fecha: d("2026-11-13"), clienteId: cf.id, origenId: o.id, destinoId: de.id, productoId: trigo.id, tipoTransporte: "PROPIO", cartaPorte: "10136122698", vaAPlanta: true } as never });
    return { trigo, cf, cargill, lote, silo, v };
  }
  const ING = ["Fecha", "FECHA CP.", "Localidad", "Nº Romaneo", "C Porte", "CTG", "Productor", "Transporte", "Chofer", "Campo", "Directo", null, "Kg Declarado", "Kg c/merma declarado", "Mermas declaradas", null, "Kg.S/merma", "Kg.C/merma", "Kl campo", "diferencia", "Kg a Liquidar", "MERMA", "Hum.%", "Puntos", "PH", "Silo", "Factor", "Observaciones", null, "Paritari", "Secado", "Fumigacion", "T Ser U$D", "TC"];
  const fila = (o: Record<string, unknown>) => ING.map((h) => (h && h in o ? o[h] : null));

  it("ingresos: propio con campo y viaje por CTG, tercero con operación; decimales y PH; ya cargados al repetir", async () => {
    const b = await base();
    const hojas = [
      { sheet: "TRIGO", data: [ING,
        fila({ Fecha: d("2026-11-13"), CTG: 10136122698, Productor: "Campo Fertil", Campo: "jorge 1", Directo: 29920, "Hum.%": 0.145, PH: 0.808 }),
        fila({ Fecha: d("2026-11-14"), CTG: 10136999999, Productor: "Granton  Damian", Campo: "La Itati", "Kg.S/merma": 30000, MERMA: 300, "Hum.%": 0.16, Puntos: 2, Silo: "2", Paritari: 90, Secado: 120, TC: 1500 }),
      ] },
      { sheet: "Posicion", data: [["CLIENTE", "Ceral"], ["x", "Trigo"]] },
    ];
    const { filas } = await leerPlanillaPlanta(hojas as never, "ingreso");
    expect(filas.length).toBe(2);
    const p = await prepararImportacionPlanta("ingreso", filas);
    expect(p.reconocer.personas.map((x) => [x.nombre, x.sugerido])).toEqual([["Campo Fertil", String(b.cf.id)], ["Granton  Damian", ""]]);
    expect(p.reconocer.campos.find((x) => x.nombre === "jorge 1")?.sugerido).toBe(String(b.lote.id));
    expect(p.reconocer.silos[0].sugerido).toBe(String(b.silo.id));
    expect([filas[0].viaje, filas[0].viajeId, filas[1].avisos]).toEqual(["V-" + String((await prisma.viaje.findFirstOrThrow()).numero).padStart(5, "0"), b.v.id, ["Falta el viaje en Transporte"]]);
    const mapas = { clientes: { "campo fertil": String(b.cf.id), "granton damian": "nuevo" }, operaciones: { "granton damian": "ACOPIO" }, lotes: { "jorge 1": String(b.lote.id) }, silos: { "2": String(b.silo.id) } };
    const r = await confirmarImportacionPlanta("ingreso", filas, mapas, [], u);
    expect(r).toMatchObject({ hechas: 2, errores: [] });
    const [i1, i2] = await prisma.ingresoPlanta.findMany({ orderBy: { id: "asc" }, include: { productor: true } });
    expect([i1.operacion, i1.directo, i1.kgSinMerma, Number(i1.humedad), Number(i1.ph), i1.viajeId, i1.loteId]).toEqual(["PROPIO", true, 29920, 14.5, 80.8, b.v.id, b.lote.id]);
    expect([i2.operacion, i2.productor.razonSocial, i2.kgSinMerma, i2.mermaKg, Number(i2.precioParitaria), Number(i2.precioSecado), i2.siloId]).toEqual(["ACOPIO", "Granton  Damian", 30000, 300, 3, 2, b.silo.id]);
    // Repetida: todo «ya cargado»
    const p2 = await prepararImportacionPlanta("ingreso", (await leerPlanillaPlanta(hojas as never, "ingreso")).filas);
    expect(p2.filas.every((f) => f.yaCargado)).toBe(true);
    // El CTG sin viaje queda en la lista de faltantes
    expect((await ctgSinViaje()).map((x) => x.ctg)).toEqual(["10136999999"]);
  });

  it("egresos: directo sin silo; de planta con el silo elegido; factor en %; comprador", async () => {
    const b = await base();
    const EGR = ["Fecha", "Romaneo", "CTG", "Cporte", "Contrato", "Titular CP", "Chofer", "Transporte", "Destino", "Remitente Com.", "Cupo", "Entregador", "Directo", "NETOS", "Kg. Declarado", "H.% Egr.", "PH", "Localidad", "Observaciones", "Desc. Puerto", "Aplicados", "Dif de Kg", "H% de Desc.", "PH", "Obs", "Proteína", "Factor", "Km", "Tarifa $", "Neto", "IVA", "Total", "Factura", "Vto Fac"];
    const f = (o: Record<string, unknown>, ph2?: number) => EGR.map((h, i) => (h === "PH" && i > 16 ? ph2 ?? null : h in o ? o[h] : null));
    const hojas = [{ sheet: "TRIGO", data: [EGR,
      f({ Fecha: d("2026-11-13"), CTG: 10136122698, "Titular CP": "CAMPO FERTIL", Destino: "CARGILL PDLL", "Remitente Com.": "cargill", Directo: 30300, "Desc. Puerto": 29920, Aplicados: 29395, Factor: "98.6%", Proteína: 0.095, "Vto Fac": "247/12/2026" }, 0.808),
      f({ Fecha: d("2026-11-15"), CTG: 10136000001, "Titular CP": "campo fertil", Destino: "COFCO", NETOS: 30000, "H.% Egr.": 0.13, PH: 0.77 }),
    ] }];
    const { filas } = await leerPlanillaPlanta(hojas as never, "egreso");
    const p = await prepararImportacionPlanta("egreso", filas);
    expect(p.reconocer.silos.map((x) => [x.clave, x.filas])).toEqual([["*trigo", 1]]);
    expect(p.reconocer.compradores[0].sugerido).toBe(String(b.cargill.id));
    const mapas = { clientes: { "campo fertil": String(b.cf.id), cargill: String(b.cargill.id) }, operaciones: {}, lotes: {}, silos: {} };
    expect((await confirmarImportacionPlanta("egreso", filas, mapas, [], u)).errores[0]).toMatch(/silo/);
    const r = await confirmarImportacionPlanta("egreso", filas, { ...mapas, silos: { "*trigo": String(b.silo.id) } }, [], u);
    expect(r).toMatchObject({ hechas: 1, errores: [] }); // el directo ya se registró en el intento anterior
    const [e1, e2] = await prisma.egresoPlanta.findMany({ orderBy: { id: "asc" }, include: { silos: true } });
    expect([e1.directo, e1.kgNetos, e1.kgAplicados, Number(e1.factor), Number(e1.proteina), Number(e1.phDescarga), e1.compradorId, e1.vtoFacturaFlete]).toEqual([true, 30300, 29395, 98.6, 9.5, 80.8, b.cargill.id, null]);
    expect([e2.directo, e2.kgNetos, Number(e2.humedad), Number(e2.ph), e2.silos.map((s) => [s.siloId, s.kg])]).toEqual([false, 30000, 13, 77, [[b.silo.id, 30000]]]);
  });
});
