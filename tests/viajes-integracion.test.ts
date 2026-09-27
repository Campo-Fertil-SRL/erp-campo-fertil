import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto, anularGasto, sugerirTarifas, type EntradaViaje } from "@/lib/viajes/servicio";
import { alertasTransporte } from "@/lib/viajes/consultas";
import { resultadoViaje } from "@/lib/viajes/calculos";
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
  const fletero = await prisma.proveedor.create({ data: { razonSocial: "Transportes Rivadavia", rubro: "TRANSPORTE" } });
  const base = await prisma.lugar.create({ data: { nombre: "Base Pergamino", zonaId: zLocal.id } });
  const puerto = await prisma.lugar.create({ data: { nombre: "Puerto Buenos Aires", zonaId: zLarga.id } });
  const sinZona = await prisma.lugar.create({ data: { nombre: "Rosario" } });
  const chofer = await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "8" } });
  const chofer2 = await prisma.chofer.create({ data: { apellido: "Sosa", nombre: "Diego", dni: "33456789" } });
  const camion = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoCamion.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } });
  const camion2 = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoCamion.id, interno: "C-02", patente: "AB124CD", estadoId: disp.id } });
  const tolva = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tipoTolva.id, interno: "A-01", patente: "AA111AA", estadoId: disp.id } });
  const tolva2 = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: tipoTolva.id, interno: "A-02", patente: "AA222AA", estadoId: disp.id } });
  const u1 = await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: camion.id, acopladoId: tolva.id, choferId: chofer.id } });
  const u2 = await prisma.unidad.create({ data: { nombre: "Equipo 2", camionId: camion2.id, acopladoId: tolva2.id } });
  const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "500" } });
  Object.assign(ctx, { cli: cli.id, fletero: fletero.id, base: base.id, puerto: puerto.id, sinZona: sinZona.id, chofer: chofer.id, chofer2: chofer2.id, camion: camion.id, camion2: camion2.id, tolva: tolva.id, tolva2: tolva2.id, u1: u1.id, u2: u2.id, soja: soja.id, campo: campo.id });
}

const ida = (o: Partial<EntradaViaje> = {}): EntradaViaje => ({
  fecha: "2026-09-20", clienteId: String(ctx.cli), origenId: String(ctx.base), destinoId: String(ctx.puerto), productoId: String(ctx.soja),
  toneladas: "30", unidadId: String(ctx.u1), choferId: String(ctx.chofer),
  tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "18000", tarifaChoferModalidad: "TONELADA", tarifaChoferValor: "1500", ...o,
});
const estadoEquipo = async (id: number) => (await prisma.equipo.findUniqueOrThrow({ where: { id }, include: { estado: true } })).estado.nombre;

beforeEach(async () => {
  await limpiar();
  await escenario();
});

describe("viajes: equipo completo y tarifas del viaje", () => {
  it("asigna el equipo entero (tractor + acoplado), calcula tarifa cliente y chofer y queda En viaje (FB-031)", async () => {
    const r = await guardarViaje(ida(), null, actor);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.estado, v.unidadId, v.camionId, v.acopladoId]).toEqual(["EN_VIAJE", ctx.u1, ctx.camion, ctx.tolva]);
    expect(v.importe.toString()).toBe("540000"); // 30 t × 18000
    expect(v.comisionImporte.toString()).toBe("45000"); // 30 t × 1500
    expect(v.retornoEstado).toBe("PENDIENTE"); // destino que requiere retorno
    expect(await estadoEquipo(ctx.camion)).toBe("En viaje");
    expect(await estadoEquipo(ctx.tolva)).toBe("En viaje");
  });

  it("cambiar el acoplado del equipo no altera los viajes ya cargados", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await prisma.unidad.update({ where: { id: ctx.u1 }, data: { acopladoId: null } });
    const e = await guardarViaje(ida({ observaciones: "balanza" }), r.id, actor);
    expect(e.ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).acopladoId).toBe(ctx.tolva);
  });

  it("guarda el N° de CTG / remito (FB-026), lo limpia y se puede borrar", async () => {
    const r = await guardarViaje(ida({ cartaPorte: "  10123456789  " }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).cartaPorte).toBe("10123456789");
    expect(await prisma.viaje.count({ where: { cartaPorte: { contains: "0123456", mode: "insensitive" } } })).toBe(1);
    await guardarViaje(ida({ cartaPorte: "R 0001-00004567" }), r.id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).cartaPorte).toBe("R 0001-00004567");
    await guardarViaje(ida({ cartaPorte: "" }), r.id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).cartaPorte).toBeNull();
  });

  it("chofer a % de la facturación y tarifa cliente por viaje", async () => {
    const r = await guardarViaje(ida({ tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "600.000", tarifaChoferModalidad: "FACTURACION", tarifaChoferValor: "10" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.importe.toString(), v.comisionImporte.toString(), v.comisionPorcentaje?.toString()]).toEqual(["600000", "60000", "10"]);
  });

  it("equipo de tercero: tarifa fletero como costo, sin equipo ni chofer propios", async () => {
    const r = await guardarViaje(ida({ tipoTransporte: "CONTRATADO", transportistaId: String(ctx.fletero), tarifaFleteroModalidad: "POR_TONELADA", tarifaFleteroValor: "15000" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.unidadId, v.camionId, v.choferId, v.comisionImporte.toString()]).toEqual([null, null, null, "0"]);
    expect([v.importe.toString(), v.fleteroImporte.toString()]).toEqual(["540000", "450000"]);
    const res = resultadoViaje(v, []);
    expect([res.ingreso.toString(), res.fletero.toString(), res.margen.toString()]).toEqual(["540000", "450000", "90000"]);
    const sinFletero = await guardarViaje(ida({ tipoTransporte: "CONTRATADO" }), null, actor);
    expect(sinFletero.ok).toBe(false);
  });

  it("mercadería propia exige el campo de origen", async () => {
    const r = await guardarViaje(ida({ mercaderiaPropia: "1" }), null, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.campoId).toBeTruthy();
    const ok = await guardarViaje(ida({ mercaderiaPropia: "1", campoId: String(ctx.campo) }), null, actor);
    if (!ok.ok) throw new Error(JSON.stringify(ok.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: ok.id } });
    expect([v.mercaderiaPropia, v.campoId]).toEqual([true, ctx.campo]);
  });

  it("no permite el mismo equipo, tractor o chofer en dos viajes en curso, ni origen = destino", async () => {
    await guardarViaje(ida(), null, actor);
    const r = await guardarViaje(ida(), null, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.unidadId).toMatch(/V-/);
      expect(r.errores.choferId).toMatch(/V-/);
    }
    const r2 = await guardarViaje(ida({ destinoId: String(ctx.base), unidadId: String(ctx.u2), choferId: String(ctx.chofer2) }), null, actor);
    expect(r2.ok).toBe(false);
  });

  it("sugiere las tarifas del último viaje igual y el % de comisión de la ficha del chofer", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    const s = await sugerirTarifas({ clienteId: ctx.cli, origenId: ctx.base, destinoId: ctx.puerto, productoId: null, choferId: ctx.chofer, fecha: new Date() });
    expect(s.cliente).toEqual({ modalidad: "POR_TONELADA", valor: "18000" });
    // La comisión es el % de la ficha del chofer (FB-029), aunque su último viaje tuviera otra tarifa
    expect(s.chofer).toEqual({ modalidad: "FACTURACION", valor: "8" });
    // sin % en la ficha: la de su último viaje
    await prisma.chofer.update({ where: { id: ctx.chofer }, data: { porcentajeComision: null } });
    expect((await sugerirTarifas({ clienteId: ctx.cli, origenId: ctx.base, destinoId: ctx.puerto, productoId: null, choferId: ctx.chofer, fecha: new Date() })).chofer).toEqual({ modalidad: "TONELADA", valor: "1500" });
    // chofer sin viajes: su % de la ficha
    await prisma.chofer.update({ where: { id: ctx.chofer2 }, data: { porcentajeComision: "9" } });
    expect((await sugerirTarifas({ clienteId: null, origenId: null, destinoId: null, productoId: null, choferId: ctx.chofer2, fecha: new Date() })).chofer).toEqual({ modalidad: "FACTURACION", valor: "9" });
  });
});

describe("viajes: toneladas, estados, gastos y retornos", () => {
  it("estado automático: sin equipo Pendiente, con equipo En viaje, con la descarga Finalizado y el equipo Disponible (FB-031)", async () => {
    const r = await guardarViaje(ida({ unidadId: "", choferId: "" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("PENDIENTE");
    expect((await guardarViaje(ida(), r.id, actor)).ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("EN_VIAJE");
    expect(await estadoEquipo(ctx.camion)).toBe("En viaje");
    // descarga sin toneladas de origen: pide las de origen
    const sinOrigen = await guardarViaje(ida({ toneladas: "", toneladasDestino: "29.5" }), r.id, actor);
    expect(sinOrigen.ok).toBe(false);
    expect((await guardarViaje(ida({ toneladas: "30", toneladasDestino: "29.5" }), r.id, actor)).ok).toBe(true);
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id }, include: { historial: { orderBy: { id: "asc" } } } });
    expect(v.estado).toBe("FINALIZADO");
    expect([v.toneladas?.toString(), v.toneladasDestino?.toString()]).toEqual(["30", "29.5"]);
    expect(v.importe.toString()).toBe("531000"); // sobre las toneladas de destino
    expect(v.comisionImporte.toString()).toBe("44250");
    expect(v.historial.map((h) => h.estado)).toEqual(["PENDIENTE", "EN_VIAJE", "FINALIZADO"]);
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
    expect(await estadoEquipo(ctx.tolva)).toBe("Disponible");
    expect((await guardarViaje(ida(), r.id, actor)).ok).toBe(false); // cerrado
  });

  it("gastos se suman, se anulan (no se borran) y quedan auditados", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    expect(await agregarGasto(r.id, { tipo: "PEAJE", descripcion: "Ruta 8", importe: "4.500,50", fecha: "2026-09-20" }, actor)).toBeNull();
    expect(await agregarGasto(r.id, { tipo: "NAFTA", descripcion: "", importe: "10", fecha: "2026-09-20" }, actor)).not.toBeNull();
    const g = await prisma.gastoViaje.findFirstOrThrow({ where: { viajeId: r.id } });
    expect(g.importe.toString()).toBe("4500.5");
    await anularGasto(g.id, actor);
    expect((await prisma.gastoViaje.findUniqueOrThrow({ where: { id: g.id } })).anulado).toBe(true);
    expect(await prisma.auditoria.count({ where: { modulo: "viajes", operacion: { in: ["GASTO", "ANULAR_GASTO"] } } })).toBe(2);
  });

  it("el retorno es un viaje más vinculado a la ida; resuelve la alerta y no admite dos", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor);
    let a = await alertasTransporte();
    expect(a.sinRetorno.map((x) => x.texto)[0]).toMatch(/C-01 viajó a Puerto Buenos Aires .* no tiene retorno/);
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.sinZona), viajeIdaId: String(r.id), toneladas: "28" }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("CONFIRMADO");
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: vuelta.id } })).importe.toString()).toBe("504000");
    a = await alertasTransporte();
    expect(a.sinRetorno).toHaveLength(0);
    await cambiarEstadoViaje(vuelta.id, "FINALIZADO", actor);
    const otra = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id) }), null, actor);
    expect(otra.ok).toBe(false);
  });

  it("vuelve sin carga y cancelar un retorno deja la ida pendiente otra vez", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await marcarRetorno(r.id, "SIN_RETORNO", actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("SIN_RETORNO");
    await marcarRetorno(r.id, "PENDIENTE", actor);
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor);
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id) }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    await cambiarEstadoViaje(vuelta.id, "CANCELADO", actor, { observacion: "se cayó la carga" });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("PENDIENTE");
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
  });
});
