import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { tramosConsumo, consumosAnormales, resumenConsumo, nivelVencimiento, proximoMantenimiento, costoKmCubierta } from "@/lib/flota/calculos";
import { crearCarga, anularCarga } from "@/lib/flota/combustible";
import { crearMantenimiento, anularMantenimiento } from "@/lib/flota/mantenimiento";
import { altaCubiertas, instalarCubierta, retirarCubierta, cambiarEstadoCubierta } from "@/lib/flota/cubiertas";
import { vencimientos } from "@/lib/flota/vencimientos";
import { costosEquipo } from "@/lib/flota/consultas";
import { ingresarStock } from "@/lib/agro/stock";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear } from "@/lib/entidades/servicio";
import { guardarViaje } from "@/lib/viajes/servicio";
import { resultadoViaje } from "@/lib/viajes/calculos";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const hoy = () => new Date().toISOString().slice(0, 10);
const enDias = (n: number) => new Date(Date.now() + n * 86400000);

describe("cálculos de flota", () => {
  const c = (id: number, fecha: string, litros: number, odometro: number, tanqueLleno = true) => ({ id, fecha: d(fecha), litros, importe: litros * 1000, odometro, tanqueLleno });
  it("consumo de tanque lleno a tanque lleno (las cargas parciales suman al tramo)", () => {
    const tramos = tramosConsumo([c(1, "2026-09-01", 400, 100000), c(2, "2026-09-03", 200, 100500, false), c(3, "2026-09-05", 160, 101000), c(4, "2026-09-09", 360, 102000)]);
    expect(tramos.map((t) => [t.km, t.litros.toString(), t.litrosCada100.toString()])).toEqual([[1000, "360", "36"], [1000, "360", "36"]]);
    expect(resumenConsumo(tramos)?.kmPorLitro.toString()).toBe("2.78");
    expect(tramos[0].costoKm.toString()).toBe("360");
  });
  it("detecta tramos que superan el promedio más la tolerancia", () => {
    const tramos = tramosConsumo([c(1, "2026-09-01", 1, 0), c(2, "2026-09-02", 350, 1000), c(3, "2026-09-03", 360, 2000), c(4, "2026-09-04", 480, 3000)]);
    const a = consumosAnormales(tramos, 15);
    expect(a.map((x) => x.cargaId)).toEqual([4]);
    expect(a[0].fecha).toEqual(d("2026-09-04"));
  });
  it("niveles de vencimiento, próximo service y costo por km de cubierta", () => {
    expect([nivelVencimiento(-1), nivelVencimiento(5), nivelVencimiento(10), nivelVencimiento(25), nivelVencimiento(60)]).toEqual(["VENCIDO", "URGENTE", "PROXIMO", "AVISO", null]);
    const p = proximoMantenimiento({ proximaFecha: null, proximoKm: 120000, proximasHoras: null }, { hoy: new Date(), km: 121000, horas: null }, { dias: 30, km: 2000, horas: 50 });
    expect(p?.vencido).toBe(true);
    expect(proximoMantenimiento({ proximaFecha: null, proximoKm: 150000, proximasHoras: null }, { hoy: new Date(), km: 121000, horas: null }, { dias: 30, km: 2000, horas: 50 })).toBeNull();
    expect(costoKmCubierta("730000", 100000)?.toString()).toBe("7.3");
    expect(costoKmCubierta("730000", 0)).toBeNull();
  });
});

describe("combustible, mantenimiento, cubiertas y documentación", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    ctx.cam = (await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C-01", patente: "AB123CD", kilometros: 100000, estadoId: disp.id } })).id;
    ctx.dep = (await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } })).id;
  });

  it("la carga valida el odómetro, actualiza los km del equipo y se anula sin borrarse", async () => {
    const r = await crearCarga({ fecha: "2026-09-10", equipoId: String(ctx.cam), litros: "400", precioLitro: "1.250,50", odometro: "101.000" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const c = await prisma.cargaCombustible.findUniqueOrThrow({ where: { id: r.id } });
    expect([c.importe.toString(), c.odometro]).toEqual(["500200", 101000]);
    expect((await prisma.equipo.findUniqueOrThrow({ where: { id: ctx.cam } })).kilometros).toBe(101000);
    const menor = await crearCarga({ fecha: "2026-09-12", equipoId: String(ctx.cam), litros: "100", precioLitro: "1250", odometro: "100500" }, actor);
    expect(menor.ok).toBe(false);
    if (!menor.ok) expect(menor.errores._).toMatch(/menores/);
    await anularCarga(r.id, actor);
    expect((await prisma.cargaCombustible.findUniqueOrThrow({ where: { id: r.id } })).activo).toBe(false);
  });

  it("el combustible cargado a un viaje resta en su resultado", async () => {
    const cli = await prisma.cliente.create({ data: { razonSocial: "Acopio" } });
    const [o, dd] = [await prisma.lugar.create({ data: { nombre: "A" } }), await prisma.lugar.create({ data: { nombre: "B" } })];
    const ch = await prisma.chofer.create({ data: { apellido: "G", nombre: "R", dni: "28123456" } });
    const u = await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: ctx.cam } });
    const v = await guardarViaje({ fecha: hoy(), clienteId: String(cli.id), origenId: String(o.id), destinoId: String(dd.id), toneladas: "30", unidadId: String(u.id), choferId: String(ch.id), tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "900000" }, null, actor);
    if (!v.ok) throw new Error(JSON.stringify(v.errores));
    await crearCarga({ fecha: hoy(), equipoId: String(ctx.cam), viajeId: String(v.id), litros: "200", precioLitro: "1000", odometro: "100300" }, actor);
    const viaje = await prisma.viaje.findUniqueOrThrow({ where: { id: v.id }, include: { cargasCombustible: true, gastos: true } });
    const res = resultadoViaje(viaje, viaje.gastos, viaje.cargasCombustible.reduce((a, c) => a + Number(c.importe), 0));
    expect([res.combustible.toString(), res.margen.toString()]).toEqual(["200000", "700000"]);
    // un viaje de otro camión no se puede imputar
    const otro = await crearCarga({ fecha: hoy(), equipoId: String(ctx.cam), viajeId: "999999", litros: "10", precioLitro: "1000" }, actor);
    expect(otro.ok).toBe(false);
  });

  it("el mantenimiento descuenta repuestos a costo promedio y anularlo los devuelve", async () => {
    const filtro = await prisma.articulo.create({ data: { nombre: "Filtro", tipo: "REPUESTO", unidad: "UNIDAD" } });
    await ingresarStock({ articuloId: filtro.id, depositoId: ctx.dep, cantidad: "10", costoUnitario: "40000", fecha: d("2026-09-01") }, actor);
    const r = await crearMantenimiento({ equipoId: String(ctx.cam), fecha: "2026-09-15", tipo: "PREVENTIVO", servicio: "Service 20.000 km", km: "102000", manoObra: "150000", proximoKm: "122000", repuestos: [{ articuloId: String(filtro.id), depositoId: String(ctx.dep), cantidad: "2" }] }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const m = await prisma.mantenimiento.findUniqueOrThrow({ where: { id: r.id } });
    expect([m.costoRepuestos.toString(), m.costoTotal.toString()]).toEqual(["80000", "230000"]);
    const stock = async () => (await prisma.stockArticulo.findFirstOrThrow({ where: { articuloId: filtro.id } })).cantidad.toString();
    expect(await stock()).toBe("8");
    const sinStock = await crearMantenimiento({ equipoId: String(ctx.cam), fecha: "2026-09-16", tipo: "CORRECTIVO", servicio: "x", repuestos: [{ articuloId: String(filtro.id), depositoId: String(ctx.dep), cantidad: "50" }] }, actor);
    expect(sinStock.ok).toBe(false);
    await anularMantenimiento(r.id, actor, "cargado dos veces");
    expect(await stock()).toBe("10");
    const c = await costosEquipo(ctx.cam, d("2026-01-01"), d("2026-12-31"));
    expect(c.mantenimiento.toString()).toBe("0");
  });

  it("cubiertas: códigos, posición única, km acumulados, recapado y costo por km", async () => {
    const cod = await altaCubiertas({ cantidad: 2, medida: "295/80 R22.5", costoUnitario: "500000" }, actor);
    expect(cod).toEqual(["CUB-0001", "CUB-0002"]);
    const [a, b] = await prisma.cubierta.findMany({ orderBy: { codigo: "asc" } });
    await instalarCubierta(a.id, { equipoId: ctx.cam, posicion: "1di", km: 100000, fecha: d("2026-01-10") }, actor);
    await expect(instalarCubierta(b.id, { equipoId: ctx.cam, posicion: "1DI", km: 100000, fecha: d("2026-01-10") }, actor)).rejects.toThrow(/ya tiene la cubierta CUB-0001/);
    await expect(retirarCubierta(a.id, { km: 90000, fecha: d("2026-06-01"), motivo: "" }, actor)).rejects.toThrow(/menores/);
    await retirarCubierta(a.id, { km: 160000, fecha: d("2026-06-01"), motivo: "Desgaste" }, actor);
    await cambiarEstadoCubierta(a.id, "RECAPADO", { fecha: d("2026-06-02") }, actor);
    await expect(cambiarEstadoCubierta(a.id, "BAJA", { fecha: d("2026-06-02") }, actor)).resolves.toBeUndefined();
    const x = await prisma.cubierta.findUniqueOrThrow({ where: { id: a.id }, include: { eventos: true } });
    expect([x.estado, x.kmAcumulados, x.eventos.map((e) => e.tipo)]).toEqual(["BAJA", 60000, ["ALTA", "INSTALACION", "RETIRO", "RECAPADO", "BAJA"]]);
    await expect(cambiarEstadoCubierta(a.id, "STOCK", { fecha: d("2026-06-03") }, actor)).rejects.toThrow(/No se puede/);
    // recapado que vuelve con costo
    await instalarCubierta(b.id, { equipoId: ctx.cam, posicion: "1DD", km: 100000, fecha: d("2026-01-10") }, actor);
    await retirarCubierta(b.id, { km: 150000, fecha: d("2026-05-01"), motivo: "" }, actor);
    await cambiarEstadoCubierta(b.id, "RECAPADO", { fecha: d("2026-05-02") }, actor);
    await cambiarEstadoCubierta(b.id, "STOCK", { fecha: d("2026-05-20"), costo: "200000" }, actor);
    const y = await prisma.cubierta.findUniqueOrThrow({ where: { id: b.id } });
    expect([y.recapados, y.costoAcumulado.toString(), costoKmCubierta(y.costoAcumulado.toString(), y.kmAcumulados)?.toString()]).toEqual([1, "700000", "14"]);
  });

  it("documentos: el tipo exige vehículo o chofer y el tablero toma el más reciente de cada uno", async () => {
    const seguro = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nombre: "Seguro" } });
    const def = obtenerEntidad("documentos")!;
    const sinEquipo = await crear(def, { tipoDocumentoId: String(seguro.id), numero: "P-1", vencimiento: "2026-10-01" }, actor);
    expect(sinEquipo.ok).toBe(false);
    if (!sinEquipo.ok) expect(sinEquipo.errores.equipoId).toMatch(/Seguro/);
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    expect((await crear(def, { tipoDocumentoId: String(seguro.id), equipoId: String(ctx.cam), numero: "P-1", vencimiento: iso(enDias(-3)) }, actor)).ok).toBe(true);
    let v = (await vencimientos()).filter((x) => x.origen === "Documentación");
    expect(v.map((x) => [x.nivel, x.titulo])).toEqual([["VENCIDO", "Seguro · C-01 (AB123CD)"]]);
    // renovado: el nuevo reemplaza al vencido en el tablero
    await crear(def, { tipoDocumentoId: String(seguro.id), equipoId: String(ctx.cam), numero: "P-2", vencimiento: iso(enDias(365)) }, actor);
    v = (await vencimientos()).filter((x) => x.origen === "Documentación");
    expect(v).toHaveLength(0);
  });
});
