import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto, anularGasto, type EntradaViaje } from "@/lib/viajes/servicio";
import { alertasTransporte } from "@/lib/viajes/consultas";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;

async function escenario() {
  actor = await adminId();
  const zLocal = await prisma.zona.findUniqueOrThrow({ where: { nombre: "Local" } });
  const zLarga = await prisma.zona.findUniqueOrThrow({ where: { nombre: "Larga distancia" } });
  const tipoCamion = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const tipoTolva = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Semirremolque tolva" } });
  const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
  const soja = await prisma.productoCarga.findUniqueOrThrow({ where: { nombre: "Soja" } });
  const cli = await prisma.cliente.create({ data: { razonSocial: "Acopio SA" } });
  const base = await prisma.lugar.create({ data: { nombre: "Base Pergamino", zonaId: zLocal.id, kmDesdeBase: 0 } });
  const puerto = await prisma.lugar.create({ data: { nombre: "Puerto Buenos Aires", localidad: "Buenos Aires", zonaId: zLarga.id, kmDesdeBase: 230 } });
  const acopio = await prisma.lugar.create({ data: { nombre: "Acopio Zárate", zonaId: zLarga.id, kmDesdeBase: 180 } });
  const chofer = await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "8" } });
  const chofer2 = await prisma.chofer.create({ data: { apellido: "Sosa", nombre: "Diego", dni: "33456789", porcentajeComision: "10" } });
  const camion = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoCamion.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } });
  const camion2 = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoCamion.id, interno: "C-02", patente: "AB124CD", estadoId: disp.id } });
  const tolva = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tipoTolva.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } });
  const tarifa = await prisma.tarifa.create({ data: { nombre: "Soja a puerto", modalidad: "POR_TONELADA", valor: "18000", clienteId: cli.id, destinoId: puerto.id, vigenciaDesde: new Date("2026-01-01T00:00:00Z") } });
  await prisma.tarifa.create({ data: { nombre: "General larga distancia", modalidad: "POR_KM", valor: "1500", zonaId: zLarga.id, vigenciaDesde: new Date("2026-01-01T00:00:00Z") } });
  Object.assign(ctx, { cli: cli.id, base: base.id, puerto: puerto.id, acopio: acopio.id, chofer: chofer.id, chofer2: chofer2.id, camion: camion.id, camion2: camion2.id, tolva: tolva.id, soja: soja.id, tarifa: tarifa.id });
}

const ida = (o: Partial<EntradaViaje> = {}): EntradaViaje => ({
  fecha: "2026-09-20", clienteId: String(ctx.cli), origenId: String(ctx.base), destinoId: String(ctx.puerto), productoId: String(ctx.soja),
  toneladas: "30", camionId: String(ctx.camion), acopladoId: String(ctx.tolva), choferId: String(ctx.chofer), kmEstimados: "230", ...o,
});
const estadoEquipo = async (id: number) => (await prisma.equipo.findUniqueOrThrow({ where: { id }, include: { estado: true } })).estado.nombre;

beforeEach(async () => {
  await limpiar();
  await escenario();
});

describe("viajes: alta, tarifa y comisión", () => {
  it("aplica la tarifa específica, guarda snapshot y queda Asignado con el camión en estado Asignado", async () => {
    const r = await guardarViaje(ida(), null, actor);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect(v.estado).toBe("ASIGNADO");
    expect(v.tarifaId).toBe(ctx.tarifa);
    expect(v.importe.toString()).toBe("540000");
    expect(v.comisionPorcentaje?.toString()).toBe("8");
    expect(v.comisionImporte.toString()).toBe("43200");
    expect(v.retornoEstado).toBe("PENDIENTE"); // destino fuera de zona
    expect(await estadoEquipo(ctx.camion)).toBe("Asignado");
    expect(await estadoEquipo(ctx.tolva)).toBe("Asignado");
  });

  it("cambiar la tarifa o el % del chofer después NO modifica el viaje ya cargado", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await prisma.tarifa.update({ where: { id: ctx.tarifa }, data: { valor: "99999" } });
    await prisma.chofer.update({ where: { id: ctx.chofer }, data: { porcentajeComision: "50" } });
    // edición sin cambiar criterios de tarifa: recalcula con el snapshot (más toneladas)
    const e = await guardarViaje(ida({ toneladas: "31", observaciones: "balanza" }), r.id, actor);
    expect(e.ok).toBe(true);
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect(v.tarifaValor?.toString()).toBe("18000");
    expect(v.importe.toString()).toBe("558000");
    expect(v.comisionPorcentaje?.toString()).toBe("8");
  });

  it("sin tarifa específica usa la general de la zona (por km) e importe manual la reemplaza", async () => {
    const r = await guardarViaje(ida({ destinoId: String(ctx.acopio), kmEstimados: "180" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).importe.toString()).toBe("270000");
    const m = await guardarViaje(ida({ camionId: String(ctx.camion2), acopladoId: "", choferId: String(ctx.chofer2), importeManual: "123456,78" }), null, actor);
    if (!m.ok) throw new Error(JSON.stringify(m.errores));
    const vm = await prisma.viaje.findUniqueOrThrow({ where: { id: m.id } });
    expect([vm.importeManual, vm.importe.toString(), vm.comisionImporte.toString()]).toEqual([true, "123456.78", "12345.68"]);
  });

  it("no permite el mismo camión o chofer en dos viajes en curso, ni origen = destino", async () => {
    await guardarViaje(ida(), null, actor);
    const r = await guardarViaje(ida({ acopladoId: "" }), null, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.camionId).toMatch(/V-/);
      expect(r.errores.choferId).toMatch(/V-/);
    }
    const r2 = await guardarViaje(ida({ destinoId: String(ctx.base), camionId: "", choferId: "", acopladoId: "" }), null, actor);
    expect(r2.ok).toBe(false);
  });

  it("valida km cargados + vacíos = reales", async () => {
    const r = await guardarViaje(ida({ kmReales: "500", kmCargados: "300", kmVacios: "100" }), null, actor);
    expect(r.ok).toBe(false);
  });
});

describe("viajes: estados, gastos y retornos", () => {
  it("recorre los estados con historial, sincroniza el camión y exige datos para finalizar", async () => {
    const r = await guardarViaje(ida({ toneladas: "" }), null, actor);
    if (!r.ok) throw new Error();
    await cambiarEstadoViaje(r.id, "CARGANDO", actor);
    expect(await estadoEquipo(ctx.camion)).toBe("Cargando");
    await cambiarEstadoViaje(r.id, "EN_VIAJE", actor, { observacion: "salió 6 am" });
    expect(await estadoEquipo(ctx.camion)).toBe("En viaje");
    await expect(cambiarEstadoViaje(r.id, "CARGANDO", actor)).rejects.toThrow(/No se puede/);
    await expect(cambiarEstadoViaje(r.id, "FINALIZADO", actor)).rejects.toThrow(/toneladas/);
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor, { toneladas: "29.5", kmReales: 240 });
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id }, include: { historial: true } });
    expect(v.estado).toBe("FINALIZADO");
    expect(v.importe.toString()).toBe("531000"); // 29,5 t × 18000 (snapshot)
    expect(v.historial.map((h) => h.estado)).toEqual(["ASIGNADO", "CARGANDO", "EN_VIAJE", "FINALIZADO"]);
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
    // cerrado: no se edita
    const e = await guardarViaje(ida(), r.id, actor);
    expect(e.ok).toBe(false);
  });

  it("gastos se suman, se anulan (no se borran) y quedan auditados", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    expect(await agregarGasto(r.id, { tipo: "PEAJE", descripcion: "Ruta 8", importe: "4.500,50", fecha: "2026-09-20" }, actor)).toBeNull();
    expect(await agregarGasto(r.id, { tipo: "NAFTA", descripcion: "", importe: "10", fecha: "2026-09-20" }, actor)).not.toBeNull();
    const g = await prisma.gastoViaje.findFirstOrThrow({ where: { viajeId: r.id } });
    expect(g.importe.toString()).toBe("4500.5");
    await anularGasto(g.id, actor);
    expect(await prisma.gastoViaje.count({ where: { viajeId: r.id } })).toBe(1);
    expect((await prisma.gastoViaje.findUniqueOrThrow({ where: { id: g.id } })).anulado).toBe(true);
    expect(await prisma.auditoria.count({ where: { modulo: "viajes", operacion: { in: ["GASTO", "ANULAR_GASTO"] } } })).toBe(2);
  });

  it("alerta fuera de zona sin retorno → se resuelve con viaje de vuelta o regreso vacío", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor, { kmReales: 235 });
    let a = await alertasTransporte();
    expect(a.sinRetorno.map((x) => x.texto)[0]).toMatch(/C-01 viajó a Buenos Aires .* no tiene retorno/);
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id), toneladas: "28" }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("CONFIRMADO");
    a = await alertasTransporte();
    expect(a.sinRetorno).toHaveLength(0);
    // segundo retorno para la misma ida: rechazado
    await cambiarEstadoViaje(vuelta.id, "FINALIZADO", actor, { kmReales: 240 });
    const otra = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id) }), null, actor);
    expect(otra.ok).toBe(false);
    // cancelar la vuelta... (ya finalizada: no se puede)
    await expect(cambiarEstadoViaje(vuelta.id, "CANCELADO", actor)).rejects.toThrow();
  });

  it("regreso vacío guarda los km y cancelar un retorno deja la ida pendiente otra vez", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await marcarRetorno(r.id, "VACIO", 230, actor);
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.retornoEstado, v.kmVaciosRegreso]).toEqual(["VACIO", 230]);
    await marcarRetorno(r.id, "PENDIENTE", null, actor);
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor, { kmReales: 230 });
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id) }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    await cambiarEstadoViaje(vuelta.id, "CANCELADO", actor, { observacion: "se cayó la carga" });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("PENDIENTE");
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
  });
});
