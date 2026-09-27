import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;
let actor = 0;

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
});

describe("campañas por producto y varios cultivos por lote", () => {
  it("la campaña por producto se nombra sola y valida el ciclo", async () => {
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const r = await crear(def("campanias"), { cultivoId: String(soja.id), ciclo: "2026/2027", nombre: "", estado: "PLANIFICADA" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.campania.findUniqueOrThrow({ where: { id: r.id } })).nombre).toBe("Soja 2026/2027");
    const mal = await crear(def("campanias"), { cultivoId: "", ciclo: "2026/2028", nombre: "", estado: "PLANIFICADA" }, actor);
    expect(mal.ok).toBe(false);
    const dup = await crear(def("campanias"), { cultivoId: String(soja.id), ciclo: "2026/2027", nombre: "", estado: "PLANIFICADA" }, actor);
    expect(dup.ok).toBe(false);
  });

  it("un lote de 100 ha admite 50 de maíz + 50 de soja en el ciclo, pero no más", async () => {
    const [soja, maiz, trigo] = await Promise.all(["Soja", "Maíz", "Trigo"].map((n) => prisma.cultivo.findUniqueOrThrow({ where: { nombre: n } })));
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "100" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "L1", superficie: "100" } });
    const cSoja = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const cMaiz = await prisma.campania.create({ data: { nombre: "Maíz 2026/2027", ciclo: "2026/2027", cultivoId: maiz.id } });
    const siembra = (campaniaId: number, cultivoId: number, ha: string) =>
      crear(def("siembras"), { campaniaId: String(campaniaId), loteId: String(lote.id), cultivoId: String(cultivoId), superficieSembrada: ha, estado: "SEMBRADA" }, actor);
    expect((await siembra(cMaiz.id, maiz.id, "50")).ok).toBe(true);
    const s2 = await siembra(cSoja.id, soja.id, "50");
    expect(s2.ok).toBe(true);
    const exceso = await siembra(cSoja.id, soja.id, "10");
    expect(exceso.ok).toBe(false);
    if (!exceso.ok) expect(exceso.errores.superficieSembrada).toMatch(/quedan 0 ha libres/);
    // cultivo distinto al de la campaña por producto
    const otro = await siembra(cSoja.id, trigo.id, "1");
    expect(otro.ok).toBe(false);
    if (!otro.ok) expect(otro.errores.cultivoId).toMatch(/otro cultivo/);
    // editar la soja a 60 ha: excede (50 de maíz + 60)
    if (!s2.ok) throw new Error();
    const ed = await actualizar(def("siembras"), s2.id, { campaniaId: String(cSoja.id), loteId: String(lote.id), cultivoId: String(soja.id), superficieSembrada: "60", estado: "SEMBRADA" }, actor);
    expect(ed.ok).toBe(false);
  });
});

describe("equipos (tractor + acoplado) y choferes", () => {
  it("un tractor o acoplado pertenece a un solo equipo activo", async () => {
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tc = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const ta = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Semirremolque tolva" } });
    const c1 = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tc.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } });
    const a1 = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: ta.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } });
    const u1 = await crear(def("unidades"), { nombre: "Equipo 1", camionId: String(c1.id), acopladoId: String(a1.id) }, actor);
    expect(u1.ok).toBe(true);
    const u2 = await crear(def("unidades"), { nombre: "Equipo 2", camionId: String(c1.id), acopladoId: String(a1.id) }, actor);
    expect(u2.ok).toBe(false);
    if (!u2.ok) expect([u2.errores.camionId, u2.errores.acopladoId]).toEqual(['Ya forma parte del equipo "Equipo 1"', 'Ya forma parte del equipo "Equipo 1"']);
    // un acoplado no puede ir como tractor
    const u3 = await crear(def("unidades"), { nombre: "Equipo 3", camionId: String(a1.id) }, actor);
    expect(u3.ok).toBe(false);
  });

  it("sueldo fijo sin importe no impide guardar (la ficha avisa) y un valor viejo de lista no bloquea la edición", async () => {
    const r = await crear(def("choferes"), { apellido: "Pérez", nombre: "Juan", dni: "30111222", estado: "ACTIVO", modalidadLiquidacion: "SUELDO_FIJO_COMISION", sueldoFijo: "" }, actor);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // chofer con una modalidad que ya no existe (ej. "Por kilómetro" de versiones anteriores): se edita igual
    await prisma.chofer.update({ where: { id: r.id }, data: { modalidadLiquidacion: "POR_KM" } });
    const ed = await actualizar(def("choferes"), r.id, { apellido: "Pérez", nombre: "Juan Carlos", dni: "30111222", estado: "ACTIVO", modalidadLiquidacion: "POR_KM" }, actor);
    expect(ed.ok).toBe(true);
    const otra = await actualizar(def("choferes"), r.id, { apellido: "Pérez", nombre: "Juan Carlos", dni: "30111222", estado: "ACTIVO", modalidadLiquidacion: "INVENTADA" }, actor);
    expect(otra.ok).toBe(false);
  });
});

describe("orígenes y destinos precargados", () => {
  it("lista sin nombres repetidos, con provincia válida y los nodos principales", async () => {
    const { LUGARES_ARGENTINA } = await import("@/lib/lugares-argentina");
    const { PROVINCIAS } = await import("@/lib/entidades/catalogo");
    const nombres = LUGARES_ARGENTINA.map((l) => l[0]);
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(LUGARES_ARGENTINA.every(([, , p]) => PROVINCIAS.some((x) => x.valor === p))).toBe(true);
    for (const n of ["Villaguay", "Rosario (puerto)", "Puerto Quequén", "Bahía Blanca (puerto Ing. White)", "Timbúes (puerto)"]) expect(nombres).toContain(n);
  });
});

describe("tractores y acoplados: campos obligatorios, ficha incompleta e importación combinada", () => {
  it("solo exige patente, marca, modelo, año y estado; interno y tipo se completan solos; chofer opcional", async () => {
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const falta = await crear(def("camiones"), { patente: "AB123CD", estadoId: String(disp.id) }, actor);
    expect(falta.ok).toBe(false);
    if (!falta.ok) expect(Object.keys(falta.errores).sort()).toEqual(["anio", "marca", "modelo"]);
    const t1 = await crear(def("camiones"), { patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", estadoId: String(disp.id) }, actor);
    const t2 = await crear(def("camiones"), { patente: "AE456CD", marca: "Volvo", modelo: "FH", anio: "2020", estadoId: String(disp.id) }, actor);
    const a1 = await crear(def("acoplados"), { patente: "AA111AA", marca: "Helvética", modelo: "Tolva 3 ejes", anio: "2018", estadoId: String(disp.id) }, actor);
    if (!t1.ok || !t2.ok || !a1.ok) throw new Error("alta");
    const [e1, e2, e3] = await Promise.all([t1, t2, a1].map((r) => prisma.equipo.findUniqueOrThrow({ where: { id: r.id }, include: { tipo: true } })));
    expect([e1.interno, e2.interno, e3.interno]).toEqual(["C-001", "C-002", "A-001"]);
    expect([e1.tipo.categoria, e3.tipo.categoria, e1.choferHabitualId]).toEqual(["CAMION", "ACOPLADO", null]);
    // al editar sin interno se conserva
    const ed = await actualizar(def("camiones"), t1.id, { patente: "AB123CD", marca: "Scania", modelo: "R450 Highline", anio: "2019", interno: "" }, actor);
    expect(ed.ok).toBe(true);
    expect((await prisma.equipo.findUniqueOrThrow({ where: { id: t1.id } })).interno).toBe("C-001");
  });

  it("marca la ficha incompleta sin impedir nada y se completa al cargar lo que falta", async () => {
    const { fichasIncompletas } = await import("@/lib/flota/ficha");
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const t = await crear(def("camiones"), { patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", estadoId: String(disp.id) }, actor);
    const a = await crear(def("acoplados"), { patente: "AA111AA", marca: "Helvética", modelo: "Tolva", anio: "2018", estadoId: String(disp.id) }, actor);
    if (!t.ok || !a.ok) throw new Error("alta");
    let m = await fichasIncompletas();
    expect(m.get(t.id)).toEqual(["chofer habitual", "kilómetros", "armar el equipo con su acoplado", "Seguro", "VTV / RTO"]);
    expect(m.get(a.id)).toEqual(["asignarlo a un equipo (tractor)", "Seguro", "VTV / RTO"]);
    const ch = await prisma.chofer.create({ data: { apellido: "G", nombre: "R", dni: "28123456" } });
    await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: t.id, acopladoId: a.id, choferId: ch.id } });
    await prisma.equipo.update({ where: { id: t.id }, data: { kilometros: 500000 } });
    for (const n of ["Seguro", "VTV / RTO"]) {
      const tipo = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nombre: n } });
      for (const e of [t.id, a.id]) await prisma.documento.create({ data: { tipoDocumentoId: tipo.id, equipoId: e, vencimiento: new Date(Date.now() + 300 * 86400000) } });
    }
    m = await fichasIncompletas();
    expect(m.size).toBe(0);
  });

  it("importa tractores y acoplados desde un mismo archivo", async () => {
    const { leerCsv, prepararImportacionVehiculos, confirmarImportacionVehiculos, TIPO_VEHICULO } = await import("@/lib/importacion");
    const csv = [
      "Tipo de vehículo;Patente;Marca;Modelo;Año;Estado;Kilómetros;Tipo",
      "(Tractor o Acoplado) — borrar esta fila;;;;;;;",
      "Tractor;AB123CD;Scania;R450;2019;Disponible;612000;",
      "Acoplado;AA111AA;Helvética;Tolva 3 ejes;2018;Disponible;;Semirremolque batea",
      "Semirremolque;AA222BB;Helvética;Tolva;2020;Disponible;;",
      "Camioneta;AC999ZZ;Toyota;Hilux;2021;Disponible;;",
      "Tractor;AA111AA;Volvo;FH;2020;Disponible;;",
      "Tractor;AE456CD;Iveco;;2021;Disponible;;",
    ].join("\n");
    const p = await prepararImportacionVehiculos(def("camiones"), def("acoplados"), leerCsv(csv));
    expect(p.faltantes).toEqual([]);
    expect(p.filas.map((f) => [f.n, f.valores[TIPO_VEHICULO], Object.keys(f.errores).join(",")])).toEqual([
      [3, "Tractor", ""],
      [4, "Acoplado", ""],
      [5, "Acoplado", ""],
      [6, "Camioneta", TIPO_VEHICULO],
      [7, "Tractor", "patente"], // misma patente que el acoplado de la fila 4
      [8, "Tractor", "modelo"],
    ]);
    const ok = p.filas.filter((f) => !Object.keys(f.errores).length);
    const r = await confirmarImportacionVehiculos({ camiones: def("camiones"), acoplados: def("acoplados") }, ok, actor);
    expect(r).toEqual({ creados: 3, completados: 0, sinCambios: 0, errores: [] });
    const eqs = await prisma.equipo.findMany({ orderBy: { patente: "asc" }, include: { tipo: true } });
    expect(eqs.map((e) => [e.patente, e.categoria, e.interno, e.tipo.nombre, e.kilometros])).toEqual([
      ["AA111AA", "ACOPLADO", "A-001", "Semirremolque batea", null],
      ["AA222BB", "ACOPLADO", "A-002", eqs[1].tipo.nombre, null],
      ["AB123CD", "CAMION", "C-001", "Camión tractor", 612000],
    ]);
    // sin permiso para acoplados: esas filas se informan, los tractores se crean
    const r2 = await confirmarImportacionVehiculos({ camiones: def("camiones") }, [{ n: 9, valores: { [TIPO_VEHICULO]: "Acoplado", patente: "AB999ZZ", marca: "X", modelo: "Y", anio: "2020", estadoId: "1" } }], actor);
    expect(r2.errores[0].mensaje).toMatch(/permiso/);
  });
});

describe("FB-011: altas rápidas desde el viaje y toneladas", () => {
  it("un cliente, producto o lugar creado rápido queda para revisar; al guardar la ficha se quita la marca", async () => {
    const { faltantesFicha } = await import("@/lib/entidades/servicio");
    const c = await prisma.cliente.create({ data: { razonSocial: "Acopio Nuevo", revisar: true } });
    expect(faltantesFicha(def("clientes"), c)).toEqual(["revisar: se cargó con datos incompletos (desde un viaje o una importación)", "cuit", "condición fiscal", "localidad"]);
    const r = await actualizar(def("clientes"), c.id, { razonSocial: "Acopio Nuevo SA", cuit: "30-71234567-1", condicionFiscal: "RI", localidad: "Villaguay" }, actor);
    expect(r.ok).toBe(true);
    const c2 = await prisma.cliente.findUniqueOrThrow({ where: { id: c.id } });
    expect([c2.revisar, faltantesFicha(def("clientes"), c2)]).toEqual([false, []]);
    const l = await prisma.lugar.create({ data: { nombre: "Acopio Los Charrúas", revisar: true } });
    expect(faltantesFicha(def("lugares"), l)).toEqual(["revisar: se cargó con datos incompletos (desde un viaje o una importación)", "provincia"]);
    const p = await prisma.productoCarga.create({ data: { nombre: `Colza ${Date.now()}`, revisar: true } });
    expect(faltantesFicha(def("productos-carga"), p)).toHaveLength(1);
  });

  it("toneladas con hasta 4 decimales; la diferencia se guarda exacta", async () => {
    const { guardarViaje, cambiarEstadoViaje } = await import("@/lib/viajes/servicio");
    const { diferenciaToneladas } = await import("@/lib/viajes/calculos");
    const cli = await prisma.cliente.create({ data: { razonSocial: "A" } });
    const [o, d] = [await prisma.lugar.create({ data: { nombre: "O" } }), await prisma.lugar.create({ data: { nombre: "D" } })];
    const fletero = await prisma.proveedor.create({ data: { razonSocial: "Fletes" } });
    const base = { fecha: "2026-09-20", clienteId: String(cli.id), origenId: String(o.id), destinoId: String(d.id), tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "10000", tipoTransporte: "CONTRATADO", transportistaId: String(fletero.id) };
    const mal = await guardarViaje({ ...base, toneladas: "30,12345" }, null, actor);
    expect(mal.ok).toBe(false);
    const r = await guardarViaje({ ...base, toneladas: "30,1234" }, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor, { toneladasDestino: "29.9876" });
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.toneladas?.toString(), v.toneladasDestino?.toString(), v.importe.toString()]).toEqual(["30.1234", "29.9876", "299876"]);
    expect(diferenciaToneladas(v.toneladas, v.toneladasDestino)?.diferencia.toString()).toBe("-0.1358");
  });
});
