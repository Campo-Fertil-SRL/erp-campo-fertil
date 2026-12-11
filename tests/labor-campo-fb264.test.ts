// FB-264: la labor se carga por campo (obligatorio); el lote es opcional.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { crearLabor } from "@/lib/agro/labores";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });

describe("FB-264: labor por campo, lote opcional", () => {
  it("campo obligatorio; sin lote queda del campo; con cultivo toma su lote; el lote tiene que ser del campo", async () => {
    const u = await adminId();
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } }), b = await prisma.campo.create({ data: { nombre: "B" } });
    const la = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "50" } });
    const lb = await prisma.lote.create({ data: { campoId: b.id, nombre: "1", superficie: "40" } });
    const s = await prisma.siembra.create({ data: { nombre: "s", campaniaId: camp.id, loteId: la.id, cultivoId: soja.id, superficieSembrada: "50" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Labranza" }, create: { nombre: "Labranza" }, update: {} });
    const base = { fecha: "2026-10-01", campaniaId: String(camp.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };

    expect(await crearLabor(base, u)).toMatchObject({ ok: false, errores: { campoId: "Obligatorio" } });
    const r1 = await crearLabor({ ...base, campoId: String(a.id) }, u);
    expect(r1.ok).toBe(true);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } })).toMatchObject({ campoId: a.id, loteId: null, siembraId: null });
    // Con el cultivo y sin lote: queda en el lote de esa siembra
    const r2 = await crearLabor({ ...base, campoId: String(a.id), siembraId: String(s.id) }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r2 as { id: number }).id } })).toMatchObject({ campoId: a.id, loteId: la.id, siembraId: s.id });
    // Lote de otro campo o siembra de otro campo: no
    expect(await crearLabor({ ...base, campoId: String(a.id), loteId: String(lb.id) }, u)).toMatchObject({ ok: false, errores: { _: "El lote no es de ese campo" } });
    expect((await crearLabor({ ...base, campoId: String(b.id), siembraId: String(s.id) }, u)).ok).toBe(false);
    // Solo con lote (como antes): el campo sale del lote
    const r3 = await crearLabor({ ...base, loteId: String(lb.id) }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r3 as { id: number }).id } })).toMatchObject({ campoId: b.id, loteId: lb.id });
  });
});

describe("FB-267: el cultivo va con la campaña", () => {
  it("con lote, la siembra de la campaña se toma sola; sin lote, la labor se reparte entre los lotes sembrados del campo", async () => {
    const { estadoAgricola } = await import("@/lib/agro/estadoResultados");
    const u = await adminId();
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } });
    const camp = await prisma.campania.create({ data: { nombre: "Colza 2026/2027", ciclo: "2026/2027", cultivoId: colza.id } });
    const a = await prisma.campo.create({ data: { nombre: "Neumann" } });
    const l1 = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "60" } });
    const l2 = await prisma.lote.create({ data: { campoId: a.id, nombre: "2", superficie: "40" } });
    const l3 = await prisma.lote.create({ data: { campoId: a.id, nombre: "3", superficie: "20" } });
    const s1 = await prisma.siembra.create({ data: { nombre: "s1", campaniaId: camp.id, loteId: l1.id, cultivoId: colza.id, superficieSembrada: "60" } });
    const s2 = await prisma.siembra.create({ data: { nombre: "s2", campaniaId: camp.id, loteId: l2.id, cultivoId: colza.id, superficieSembrada: "40" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Labranza" }, create: { nombre: "Labranza" }, update: {} });
    const base = { fecha: "2026-10-01", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };
    const r1 = await crearLabor({ ...base, loteId: String(l2.id), costoServicio: "400000" }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } })).toMatchObject({ siembraId: s2.id });
    await crearLabor({ ...base, costoServicio: "1000000" }, u); // todo el campo
    await crearLabor({ ...base, loteId: String(l3.id), costoServicio: "50000" }, u); // lote sin sembrar: queda en el campo
    const e = await estadoAgricola("2026/2027");
    const items = e.campos[0].lineas.movSuelo.items;
    const de = (id: number | null) => items.filter((i) => (i.siembraId ?? null) === id).reduce((x, i) => x + Number(i.ars), 0);
    // 1.000.000 por ha sembradas: 600.000 al lote 1 y 400.000 al lote 2 (+ 400.000 de su labor); 50.000 sin cultivo
    expect([de(s1.id), de(s2.id), de(null)]).toEqual([600000, 800000, 50000]);
    expect(String(e.campos[0].lineas.movSuelo.ars)).toBe("1450000");
  });
});

describe("FB-268: insumos de la labor cargados a mano", () => {
  it("suman al costo de la labor y al estado de resultados, sin tocar el stock", async () => {
    const { estadoAgricola } = await import("@/lib/agro/estadoResultados");
    const u = await adminId();
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const l1 = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "100" } });
    const s1 = await prisma.siembra.create({ data: { nombre: "s1", campaniaId: camp.id, loteId: l1.id, cultivoId: soja.id, superficieSembrada: "100" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const base = { fecha: "2026-11-01", campaniaId: String(camp.id), campoId: String(a.id), loteId: String(l1.id), tipoLaborId: String(tipo.id), hectareas: "100", costoServicio: "500000", insumos: [] };
    expect(await crearLabor({ ...base, insumosManuales: [{ descripcion: "Glifosato", categoria: "HERBICIDA", importe: "" }] }, u)).toMatchObject({ ok: false, errores: { manual0: expect.stringMatching(/valor/) } });
    const r = await crearLabor({ ...base, insumosManuales: [
      { descripcion: "Glifosato", categoria: "HERBICIDA", cantidad: "200", unidad: "l", importe: "1.200.000" },
      { descripcion: "Semilla soja", categoria: "SEMILLA", importe: "3000000" },
      { descripcion: "", categoria: "OTRO", importe: "" }, // renglón vacío: se ignora
    ] }, u);
    expect(r.ok).toBe(true);
    const lab = await prisma.labor.findUniqueOrThrow({ where: { id: (r as { id: number }).id }, include: { insumosManuales: true } });
    expect([String(lab.costoInsumos), String(lab.costoTotal), lab.insumosManuales.length, lab.siembraId]).toEqual(["4200000", "4700000", 2, s1.id]);
    expect(await prisma.movimientoStock.count()).toBe(0);
    const e = await estadoAgricola("2026/2027");
    expect([String(e.campos[0].lineas.herbicida.ars), String(e.campos[0].lineas.semilla.ars)]).toEqual(["1200000", "3000000"]);
  });
});

describe("FB-270: servicio de la labor por valor/ha en pesos o dólares", () => {
  it("usa el dólar divisa de la fecha de compra para pesificar o dolarizar", async () => {
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Siembra" }, create: { nombre: "Siembra" }, update: {} });
    const base = { fecha: "2026-11-05", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };
    // Sin dólar divisa a esa fecha: no deja guardar
    expect(await crearLabor({ ...base, precioHa: "20", monedaPrecio: "USD", fechaPrecio: "2026-10-01" }, u)).toMatchObject({ ok: false, errores: { fechaPrecio: expect.stringMatching(/dólar divisa/) } });
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR_DIVISA", fecha: new Date("2026-10-01T00:00:00Z"), valor: "1500", fuente: "MANUAL" },
      { tipo: "DOLAR_DIVISA", fecha: new Date("2026-11-03T00:00:00Z"), valor: "1600", fuente: "MANUAL" },
      { tipo: "DOLAR", fecha: new Date("2026-10-01T00:00:00Z"), valor: "1550", fuente: "MANUAL" },
    ] });
    // US$ 20/ha × 100 ha, comprado el 01/10 (divisa 1.500) → $ 3.000.000 y US$ 2.000
    const r1 = await crearLabor({ ...base, precioHa: "20", monedaPrecio: "USD", fechaPrecio: "2026-10-01" }, u);
    const l1 = await prisma.labor.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } });
    expect([String(l1.costoServicio), String(l1.costoServicioUsd), String(l1.dolarPrecio), String(l1.costoTotal)]).toEqual(["3000000", "2000", "1500", "3000000"]);
    // $ 32.000/ha × 100 ha, sin fecha de compra (usa la de la labor, 05/11: divisa del 03/11 = 1.600) → US$ 2.000
    const r2 = await crearLabor({ ...base, precioHa: "32.000", monedaPrecio: "ARS" }, u);
    const l2 = await prisma.labor.findUniqueOrThrow({ where: { id: (r2 as { id: number }).id } });
    expect([String(l2.costoServicio), String(l2.costoServicioUsd), String(l2.dolarPrecio)]).toEqual(["3200000", "2000", "1600"]);
  });
});

describe("FB-271: insumos a mano por valor/ha o total, en pesos o dólares", () => {
  it("usa el dólar divisa de la fecha de compra de cada insumo", async () => {
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const base = { fecha: "2026-11-05", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };
    expect(await crearLabor({ ...base, insumosManuales: [{ descripcion: "Glifosato", categoria: "HERBICIDA", valor: "8", modo: "USD_HA", fechaCompra: "2026-09-01" }] }, u)).toMatchObject({ ok: false, errores: { manual0: expect.stringMatching(/dólar divisa/) } });
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR_DIVISA", fecha: new Date("2026-09-01T00:00:00Z"), valor: "1400", fuente: "MANUAL" },
      { tipo: "DOLAR_DIVISA", fecha: new Date("2026-11-04T00:00:00Z"), valor: "1600", fuente: "MANUAL" },
    ] });
    const r = await crearLabor({ ...base, insumosManuales: [
      { descripcion: "Glifosato", categoria: "HERBICIDA", valor: "8", modo: "USD_HA", fechaCompra: "2026-09-01" }, // 8 × 100 = US$ 800 × 1.400 = $ 1.120.000
      { descripcion: "Fertilizante", categoria: "FERTILIZANTE", valor: "3.200.000", modo: "ARS" }, // $ total, compra = fecha labor (divisa 1.600) → US$ 2.000
      { descripcion: "Coadyuvante", categoria: "OTRO", valor: "1000", modo: "ARS_HA", fechaCompra: "2026-11-04" }, // $ 100.000 → US$ 62,50
    ] }, u);
    const lab = await prisma.labor.findUniqueOrThrow({ where: { id: (r as { id: number }).id }, include: { insumosManuales: { orderBy: { id: "asc" } } } });
    expect(lab.insumosManuales.map((m) => [String(m.importe), String(m.importeUsd), String(m.dolar), m.porHa, m.moneda])).toEqual([
      ["1120000", "800", "1400", true, "USD"], ["3200000", "2000", "1600", false, "ARS"], ["100000", "62.5", "1600", true, "ARS"],
    ]);
    expect(String(lab.costoInsumos)).toBe("4420000");
  });
});

describe("FB-272: servicio propio o de tercero; insumo manual por unidad", () => {
  it("propio queda pendiente; tercero exige contratista y valor, con la cotización cargada o la del día", async () => {
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Siembra" }, create: { nombre: "Siembra" }, update: {} });
    const cont = await prisma.proveedor.create({ data: { razonSocial: "Contratista SA" } });
    await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: new Date("2026-11-04T00:00:00Z"), valor: "1600", fuente: "MANUAL" } });
    const base = { fecha: "2026-11-05", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };
    // Propio: aunque manden valor o contratista, el servicio queda en 0 (pendiente)
    const p1 = await crearLabor({ ...base, servicio: "PROPIO", precioHa: "20", monedaPrecio: "USD", contratistaId: String(cont.id) }, u);
    expect(await prisma.labor.findUniqueOrThrow({ where: { id: (p1 as { id: number }).id } })).toMatchObject({ contratistaId: null, precioHa: null });
    expect(String((await prisma.labor.findUniqueOrThrow({ where: { id: (p1 as { id: number }).id } })).costoServicio)).toBe("0");
    // Tercero sin contratista ni valor: error
    expect(await crearLabor({ ...base, servicio: "TERCERO" }, u)).toMatchObject({ ok: false, errores: { contratistaId: expect.any(String) } }); // FB-367: el valor por ha ya no es obligatorio
    // Tercero con cotización cargada a mano (1.500): US$ 10 × 100 = US$ 1.000 = $ 1.500.000
    const t1 = await crearLabor({ ...base, servicio: "TERCERO", contratistaId: String(cont.id), precioHa: "10", monedaPrecio: "USD", cotizacion: "1500" }, u);
    const l1 = await prisma.labor.findUniqueOrThrow({ where: { id: (t1 as { id: number }).id } });
    expect([String(l1.costoServicio), String(l1.dolarPrecio)]).toEqual(["1500000", "1500"]);
    // Sin cotización: la del día (último anterior: 1.600) · insumo manual por unidad: 50 l × US$ 6 = US$ 300 = $ 480.000
    const t2 = await crearLabor({ ...base, servicio: "TERCERO", contratistaId: String(cont.id), precioHa: "10", monedaPrecio: "USD", insumosManuales: [{ descripcion: "Coadyuvante", categoria: "OTRO", cantidad: "50", unidad: "l", valor: "6", modo: "USD_U" }] }, u);
    const l2 = await prisma.labor.findUniqueOrThrow({ where: { id: (t2 as { id: number }).id }, include: { insumosManuales: true } });
    expect([String(l2.costoServicio), String(l2.dolarPrecio), String(l2.insumosManuales[0].importe), String(l2.insumosManuales[0].importeUsd)]).toEqual(["1600000", "1600", "480000", "300"]);
    // Por unidad sin cantidad: error
    expect(await crearLabor({ ...base, insumosManuales: [{ descripcion: "X", categoria: "OTRO", valor: "6", modo: "USD_U" }] }, u)).toMatchObject({ ok: false, errores: { manual0: "Cargá la cantidad" } });
  });
});

describe("FB-328: insumo manual nuevo se guarda como artículo", () => {
  it("con «guardarlo como artículo» se crea el insumo con su grupo, unidad y valor; si ya existe, no se duplica", async () => {
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Labranza" }, create: { nombre: "Labranza" }, update: {} });
    const base = { fecha: "2026-10-01", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "100", insumos: [] };
    await prisma.articulo.deleteMany({ where: { nombre: { in: ["Fungicida FB328", "Glifosato FB328"] } } });
    await prisma.articulo.create({ data: { tipo: "INSUMO_AGRO", nombre: "Glifosato FB328", categoria: "HERBICIDA", unidad: "L", precioCosto: "4", monedaPrecio: "USD" } });
    const r = await crearLabor({ ...base, insumosManuales: [
      { descripcion: "Fungicida FB328", categoria: "HERBICIDA", cantidad: "10", unidad: "l", valor: "12,5", modo: "ARS_U", nuevoArticulo: true },
      { descripcion: "glifosato fb328", categoria: "HERBICIDA", cantidad: "5", unidad: "l", valor: "4", modo: "ARS_U", nuevoArticulo: true },
    ] }, u);
    expect(r).toMatchObject({ ok: true });
    const f = await prisma.articulo.findFirstOrThrow({ where: { nombre: "Fungicida FB328" } });
    expect([f.tipo, f.categoria, f.unidad, Number(f.precioCosto), f.monedaPrecio]).toEqual(["INSUMO_AGRO", "HERBICIDA", "L", 12.5, "ARS"]);
    expect(await prisma.articulo.count({ where: { nombre: { equals: "Glifosato FB328", mode: "insensitive" } } })).toBe(1);
    await prisma.articulo.deleteMany({ where: { nombre: { in: ["Fungicida FB328", "Glifosato FB328"] } } });
  });
});

describe("FB-342: labor repartida en varios campos / lotes", () => {
  it("una labor por parte, unidas por el grupo; insumos, servicio y litros en proporción a las ha; si una parte falla, no queda ninguna", async () => {
    const { crearLaborRepartida } = await import("@/lib/agro/labores");
    const { ingresarStock } = await import("@/lib/agro/stock");
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } }), b = await prisma.campo.create({ data: { nombre: "B" } });
    const lb = await prisma.lote.create({ data: { campoId: b.id, nombre: "1", superficie: "40" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const dep = (await prisma.deposito.upsert({ where: { nombre: "Dep FB342" }, update: {}, create: { nombre: "Dep FB342" } })).id;
    const art = await prisma.articulo.create({ data: { nombre: "Glifo FB342", tipo: "INSUMO_AGRO", unidad: "L" } });
    await ingresarStock({ articuloId: art.id, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: new Date("2026-10-01T00:00:00Z") }, u);
    const base = { fecha: "2026-10-02", campaniaId: String(camp.id), tipoLaborId: String(tipo.id), hectareas: "", costoServicio: "1000", combustibleLitros: "90",
      insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "90" }] };
    const r = await crearLaborRepartida(base as never, [{ campoId: String(a.id), hectareas: "60" }, { campoId: String(b.id), loteId: String(lb.id), hectareas: "30" }], u);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const labs = await prisma.labor.findMany({ where: { id: { in: r.ids } }, orderBy: { id: "asc" }, include: { consumos: true } });
    expect(labs.map((l) => [l.campoId, l.loteId, Number(l.hectareas), Number(l.costoServicio), Number(l.combustibleLitros), l.consumos.reduce((x, c) => x - Number(c.cantidad), 0)])).toEqual([[a.id, null, 60, 666.667, 60, 60], [b.id, lb.id, 30, 333.333, 30, 30]].map((x) => x.map((v) => (typeof v === "number" && !Number.isInteger(v) ? expect.closeTo(v, 2) : v))));
    expect(new Set(labs.map((l) => l.grupo)).size).toBe(1);
    expect(labs[0].grupo).toBeTruthy();
    expect(Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: art.id } })).cantidad)).toBe(10);
    // No alcanza el stock en la segunda parte: no queda ninguna
    const antes = await prisma.labor.count();
    const r2 = await crearLaborRepartida({ ...base, insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "15" }] } as never, [{ campoId: String(a.id), hectareas: "10" }, { campoId: String(b.id), hectareas: "40" }], u);
    expect(r2.ok).toBe(false);
    expect(await prisma.labor.count()).toBe(antes);
    expect(Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: art.id } })).cantidad)).toBe(10);
    // Al menos dos partes
    expect(await crearLaborRepartida(base as never, [{ campoId: String(a.id), hectareas: "10" }], u)).toMatchObject({ ok: false });
  });
});

describe("FB-343: modificar una labor sin anularla", () => {
  it("devuelve los insumos al stock y vuelve a descontar con los datos corregidos; los cargados a mano se reemplazan", async () => {
    const { ingresarStock } = await import("@/lib/agro/stock");
    const { anularLabor } = await import("@/lib/agro/labores");
    const u = await adminId();
    const camp = await prisma.campania.create({ data: { nombre: "2026/2027", ciclo: "2026/2027" } });
    const a = await prisma.campo.create({ data: { nombre: "A" } }), b = await prisma.campo.create({ data: { nombre: "B" } });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Pulverización" }, create: { nombre: "Pulverización" }, update: {} });
    const dep = (await prisma.deposito.upsert({ where: { nombre: "Dep FB343" }, update: {}, create: { nombre: "Dep FB343" } })).id;
    const art = await prisma.articulo.create({ data: { nombre: "Glifo FB343", tipo: "INSUMO_AGRO", unidad: "L" } });
    await ingresarStock({ articuloId: art.id, depositoId: dep, cantidad: "100", costoUnitario: "10", fecha: new Date("2026-10-01T00:00:00Z") }, u);
    const saldo = async () => Number((await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: art.id } })).cantidad);
    const base = { fecha: "2026-10-02", campaniaId: String(camp.id), campoId: String(a.id), tipoLaborId: String(tipo.id), hectareas: "50", costoServicio: "1000",
      insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "80" }], insumosManuales: [{ descripcion: "Coadyuvante", categoria: "OTRO", valor: "500", modo: "ARS" }] };
    const r = await crearLabor(base, u);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect(await saldo()).toBe(20);
    // Se corrige: otro campo, otras ha, 30 l en vez de 80 y otro insumo manual
    const e1 = await crearLabor({ ...base, campoId: String(b.id), hectareas: "40", insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "30" }], insumosManuales: [{ descripcion: "Aceite", categoria: "OTRO", valor: "200", modo: "ARS" }] }, u, undefined, r.id);
    if (!e1.ok) throw new Error(JSON.stringify(e1.errores));
    expect(e1.id).toBe(r.id);
    expect(await saldo()).toBe(70);
    const l = await prisma.labor.findUniqueOrThrow({ where: { id: r.id }, include: { consumos: true, insumosManuales: true } });
    expect([l.campoId, Number(l.hectareas), Number(l.costoInsumos), Number(l.costoTotal)]).toEqual([b.id, 40, 300 + 200, 1500]);
    expect(l.consumos.map((c) => [c.tipo, Number(c.cantidad)])).toEqual([["CONSUMO", -30]]);
    expect(l.insumosManuales.map((m) => m.descripcion)).toEqual(["Aceite"]);
    expect(await prisma.labor.count()).toBe(1);
    // Si no alcanza el stock, la labor queda como estaba
    const e2 = await crearLabor({ ...base, insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "150" }] }, u, undefined, r.id);
    expect(e2.ok).toBe(false);
    expect(await saldo()).toBe(70);
    expect(Number((await prisma.labor.findUniqueOrThrow({ where: { id: r.id } })).hectareas)).toBe(40);
    // Se puede usar lo que la misma labor tenía descontado (30 + 70 = 100)
    expect((await crearLabor({ ...base, insumos: [{ articuloId: String(art.id), depositoId: String(dep), cantidad: "100" }] }, u, undefined, r.id)).ok).toBe(true);
    expect(await saldo()).toBe(0);
    // Anulada: no se modifica; y anular después de corregir devuelve solo lo vigente
    await anularLabor(r.id, u, "prueba");
    expect(await saldo()).toBe(100);
    expect(await crearLabor(base, u, undefined, r.id)).toMatchObject({ ok: false, errores: { _: expect.stringMatching(/anulada/) } });
  });
});
