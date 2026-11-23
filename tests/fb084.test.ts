import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { estadoAgricola, lineaDeArticulo, lineaDeCategoria, lineaDeLabor, precioHaVigente } from "@/lib/agro/estadoResultados";
import { limpiar } from "./helpers";

const f = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: { toString(): string } | null | undefined) => x?.toString() ?? null;
beforeEach(async () => { await limpiar(); });

describe("FB-084: estado de resultados agrícola por campo", () => {
  it("clasifica insumos, labores y categorías de gasto en las líneas", () => {
    expect(["SEMILLA", "INOCULANTE", "HERBICIDA", "FUNGICIDA", "FERTILIZANTE", null].map(lineaDeArticulo)).toEqual(["semilla", "semilla", "herbicida", "herbicida", "fertilizante", "otros"]);
    expect(["Pulverización", "Fumigación aérea", "Fertilización", "Aplicación con drones", "Labranza", "Movimiento de suelo", "Siembra", "Cosecha"].map(lineaDeLabor)).toEqual(["comFumigadores", "comFumigadores", "comFertilizadores", "comDrones", "movSuelo", "movSuelo", "laborSiembra", "laborCosecha"]);
    expect(["Mano de obra", "Luz", "Internet", "Combustibles varios", "Gasoil", "Servicios de terceros", "Honorarios ingeniero", "Seguros"].map(lineaDeCategoria)).toEqual(["manoObra", "luz", "internet", "combustiblesVarios", "combustible", "serviciosTerceros", "comIngenieros", "seguros"]);
    const t = [{ tipoLaborId: 1, desde: f("2026-09-01"), precioHa: "10000" }, { tipoLaborId: 1, desde: f("2026-11-01"), precioHa: "12000" }];
    expect([precioHaVigente(t, 1, f("2026-08-31")), precioHaVigente(t, 1, f("2026-10-15")), precioHaVigente(t, 1, f("2026-11-01"))].map(s)).toEqual([null, "10000", "12000"]);
  });

  it("arma las líneas de cada campo con insumos, labores, combustible, gastos del ciclo y arrendamiento", async () => {
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const a = await prisma.campo.create({ data: { nombre: "A", superficieTotal: "100", tenencia: "ARRENDADO" } });
    await prisma.contratoArrendamiento.create({ data: { campoId: a.id, forma: "MONTO_HA", moneda: "ARS", valorHa: "1000" } }); // FB-178: el arrendamiento es un contrato
    const b = await prisma.campo.create({ data: { nombre: "B", superficieTotal: "50", tenencia: "PROPIO" } });
    const la = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "100" } });
    const lb = await prisma.lote.create({ data: { campoId: b.id, nombre: "1", superficie: "50" } });
    const sa = await prisma.siembra.create({ data: { nombre: "sa", campaniaId: camp.id, loteId: la.id, cultivoId: soja.id, superficieSembrada: "100", estado: "SEMBRADA" } });
    await prisma.siembra.create({ data: { nombre: "sb", campaniaId: camp.id, loteId: lb.id, cultivoId: soja.id, superficieSembrada: "50", estado: "SEMBRADA" } });
    const tipo = async (n: string) => prisma.tipoLabor.upsert({ where: { nombre: n }, create: { nombre: n }, update: {} });
    const [siembra, pulv, labranza] = [await tipo("Siembra"), await tipo("Pulverización"), await tipo("Labranza")];
    const contratista = await prisma.proveedor.create({ data: { razonSocial: "Aplicaciones Sur" } });
    // Siembra con semilla y gasoil cargado a la labor
    const l1 = await prisma.labor.create({ data: { fecha: f("2026-11-10"), campaniaId: camp.id, loteId: la.id, siembraId: sa.id, tipoLaborId: siembra.id, hectareas: "100" } });
    const dep = await prisma.deposito.upsert({ where: { nombre: "Galpón FB-084" }, create: { nombre: "Galpón FB-084" }, update: {} });
    const sem = await prisma.articulo.upsert({ where: { nombre: "Semilla soja FB-084" }, create: { nombre: "Semilla soja FB-084", tipo: "INSUMO_AGRO", categoria: "SEMILLA", unidad: "KG" }, update: {} });
    await prisma.movimientoStock.create({ data: { fecha: f("2026-11-10"), tipo: "CONSUMO", articuloId: sem.id, depositoId: dep.id, cantidad: "-7000", costoUnitario: "500", costoTotal: "-3500000", laborId: l1.id } });
    const tipoEq = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tractor = await prisma.equipo.create({ data: { interno: "T1", tipoId: tipoEq.id, categoria: "OTRO", estadoId: est.id } as never });
    await prisma.cargaCombustible.create({ data: { fecha: f("2026-11-10"), equipoId: tractor.id, laborId: l1.id, litros: "500", precioLitro: "1200", importe: "600000" } });
    // Pulverización de un contratista sin importe: se valúa con el precio por ha vigente
    await prisma.tarifaLaborHa.create({ data: { tipoLaborId: pulv.id, desde: f("2026-09-01"), precioHa: "9000" } });
    await prisma.labor.create({ data: { fecha: f("2026-12-01"), campaniaId: camp.id, loteId: la.id, siembraId: sa.id, tipoLaborId: pulv.id, contratistaId: contratista.id, hectareas: "100" } });
    // Labranza con importe cargado
    await prisma.labor.create({ data: { fecha: f("2026-10-01"), campaniaId: camp.id, loteId: la.id, siembraId: sa.id, tipoLaborId: labranza.id, hectareas: "100", costoServicio: "2000000" } });
    // Gastos del ciclo: mano de obra para todos (por ha: A 100, B 50) y luz solo del campo B
    await prisma.gastoAgroCiclo.createMany({ data: [
      { ciclo: "2026/2027", fecha: f("2026-12-31"), rubro: "MANO_DE_OBRA", descripcion: "Sueldos", importe: "3000000" },
      { ciclo: "2026/2027", fecha: f("2026-12-31"), rubro: "LUZ", campoId: b.id, descripcion: "Luz B", importe: "150000" },
      { ciclo: "2026/2027", fecha: f("2026-12-31"), rubro: "INTERNET", descripcion: "Anulado", importe: "999", anulado: true },
    ] });

    // FB-165: servicios de planta del cereal propio de B (no se facturan) = gasto del campo; los de un tercero, no
    const prod = await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const cf = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } });
    const ter = await prisma.cliente.create({ data: { razonSocial: "Tercero" } });
    const ing = (o: Record<string, unknown>) => prisma.ingresoPlanta.create({ data: { fecha: f("2027-04-10"), productoId: prod.id, kgSinMerma: 30000, kgConMerma: 30000, netoServicios: "50000", totalServicios: "60500", ...o } as never });
    await ing({ productorId: cf.id, operacion: "PROPIO", campoId: b.id, campaniaId: camp.id, estadoServicios: "INTERNO" });
    await ing({ productorId: ter.id, operacion: "ACOPIO", campoId: b.id });
    await ing({ productorId: cf.id, operacion: "PROPIO", campoId: b.id, fecha: f("2028-08-10") }); // otra campaña
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: f("2027-01-15"), valor: "1400", fuente: "MANUAL" } });
    const r = await estadoAgricola("2026/2027", { hoy: f("2027-01-15") });
    const A = r.campos.find((c) => c.campoId === a.id)!, B = r.campos.find((c) => c.campoId === b.id)!;
    const v = (c: typeof A, k: keyof typeof A.lineas) => s(c.lineas[k].ars);
    expect([v(A, "semilla"), v(A, "combustible"), v(A, "comFumigadores"), v(A, "movSuelo"), v(A, "manoObra"), v(A, "luz"), v(A, "arrendamiento")]).toEqual(["3500000", "600000", "900000", "2000000", "2000000", "0", "100000"]);
    expect([v(B, "manoObra"), v(B, "luz"), v(B, "internet"), v(B, "arrendamiento"), v(B, "planta"), v(A, "planta")]).toEqual(["1000000", "150000", "0", "0", "50000", "0"]);
    expect(B.avisos.join()).toMatch(/Arrendamiento: Falta cargar/);
    expect(A.lineas.manoObra.items[0].detalle).toMatch(/100 de 150 ha/);
    expect(s(A.costos.ars)).toBe(String(3500000 + 600000 + 900000 + 2000000 + 2000000 + 100000));
    expect(s(A.resultado.ars)).toBe(String(-(3500000 + 600000 + 900000 + 2000000 + 2000000 + 100000)));
    expect(A.lineas.comFumigadores.items[0].detalle).toMatch(/100 ha × \$ 9000 por ha/);
    expect([s(r.total.lineas.manoObra.ars), s(r.total.ha)]).toEqual(["3000000", "150"]);
  });
});
