import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, repararEquiposSinViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto, anularGasto, sugerirTarifas, type EntradaViaje } from "@/lib/viajes/servicio";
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
  tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "18000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "1500", ...o,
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
    expect([v.importeChofer.toString(), v.comisionImporte.toString()]).toEqual(["45000", "3600"]); // 30 t × 1500; comisión estimada 8 % de la ficha
    expect(v.retornoEstado).toBe("PENDIENTE"); // destino que requiere retorno
    expect(await estadoEquipo(ctx.camion)).toBe("Cargado");
    expect(await estadoEquipo(ctx.tolva)).toBe("Cargado");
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

  it("retorno previsto: se pregunta al guardar, origen por defecto el destino, y se usa al cargar el retorno (FB-036)", async () => {
    const sinRespuesta = await guardarViaje(ida({ tieneRetorno: "" }), null, actor);
    expect(sinRespuesta.ok === false && sinRespuesta.errores.tieneRetorno).toMatch(/retorno/);
    const sinDestino = await guardarViaje(ida({ tieneRetorno: "SI" }), null, actor);
    expect(sinDestino.ok === false && sinDestino.errores.retornoDestinoId).toBeTruthy();
    const r = await guardarViaje(ida({ tieneRetorno: "SI", retornoDestinoId: String(ctx.base) }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.retornoEstado, v.retornoOrigenId, v.retornoDestinoId]).toEqual(["CONFIRMADO", ctx.puerto, ctx.base]);
    // Sin retorno: queda así y sin origen/destino de retorno (viaje sin retorno automático)
    const otro = await guardarViaje(ida({ unidadId: String(ctx.u2), choferId: String(ctx.chofer2), tieneRetorno: "NO", retornoDestinoId: String(ctx.base) }), null, actor);
    if (!otro.ok) throw new Error(JSON.stringify(otro.errores));
    const v2 = await prisma.viaje.findUniqueOrThrow({ where: { id: otro.id }, include: { viajeRetorno: true } });
    expect([v2.retornoEstado, v2.retornoOrigenId, v2.retornoDestinoId, v2.viajeRetorno]).toEqual(["SIN_RETORNO", null, null, null]);
    // Con retorno cargado ya no se puede decir que no tiene
    const r3 = await guardarViaje(ida({ tieneRetorno: "NO" }), r.id, actor);
    expect(r3.ok === false && r3.errores.tieneRetorno).toMatch(/ya tiene un viaje de retorno/);
  });

  it("con retorno se crea solo el viaje de retorno: Pendiente → En viaje con t de origen → Finalizado; cancelado = Retorno anulado (FB-047)", async () => {
    const r = await guardarViaje(ida({ tieneRetorno: "SI", retornoDestinoId: String(ctx.sinZona) }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const ret = await prisma.viaje.findFirstOrThrow({ where: { viajeIdaId: r.id } });
    expect([ret.origenId, ret.destinoId, ret.unidadId, ret.choferId, ret.estado, ret.clienteId]).toEqual([ctx.puerto, ctx.sinZona, ctx.u1, ctx.chofer, "PENDIENTE", ctx.cli]);
    // Guardar la ida otra vez no duplica el retorno; si cambia el destino del retorno, lo acompaña (sigue pendiente)
    expect((await guardarViaje(ida({ tieneRetorno: "SI", retornoDestinoId: String(ctx.base) }), r.id, actor)).ok).toBe(true);
    expect((await prisma.viaje.findMany({ where: { viajeIdaId: r.id } })).map((x) => x.destinoId)).toEqual([ctx.base]);
    const datosRet = (o: Partial<EntradaViaje> = {}) => ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id), toneladas: "", ...o });
    expect((await guardarViaje(datosRet({ toneladas: "27" }), ret.id, actor)).ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: ret.id } })).estado).toBe("EN_VIAJE");
    // Cancelar el retorno: la ida queda con «Retorno anulado» y editarla no lo vuelve a crear
    await cambiarEstadoViaje(ret.id, "CANCELADO", actor, { observacion: "no se cargó" });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("ANULADO");
    expect((await guardarViaje(ida({ tieneRetorno: "SI", retornoDestinoId: String(ctx.base) }), r.id, actor)).ok).toBe(true);
    expect([(await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado, await prisma.viaje.count({ where: { viajeIdaId: r.id } })]).toEqual(["ANULADO", 0]);
  });

  it("la tarifa del chofer no puede superar la del cliente (FB-048)", async () => {
    const mayor = await guardarViaje(ida({ tarifaChoferValor: "18500" }), null, actor);
    expect(mayor.ok === false && mayor.errores.tarifaChoferValor).toMatch(/no puede ser mayor/);
    expect((await guardarViaje(ida({ tarifaChoferValor: "18000" }), null, actor)).ok).toBe(true); // igual, sí
    // Modalidades distintas: se comparan los importes (30 t × 18.000 = 540.000)
    const porViaje = await guardarViaje(ida({ unidadId: String(ctx.u2), choferId: String(ctx.chofer2), tarifaChoferModalidad: "POR_VIAJE", tarifaChoferValor: "600000" }), null, actor);
    expect(porViaje.ok).toBe(false);
  });

  it("tarifa del chofer por viaje (monto) y tarifa cliente por viaje (FB-033)", async () => {
    const r = await guardarViaje(ida({ tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "600.000", tarifaChoferModalidad: "POR_VIAJE", tarifaChoferValor: "550.000" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.importe.toString(), v.importeChofer.toString(), v.comisionValor?.toString(), v.comisionImporte.toString()]).toEqual(["600000", "550000", "8", "44000"]);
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

  it("anular viajes (FB-121): todo o nada, también finalizados, con retorno y equipos", async () => {
    const { anularViajes } = await import("@/lib/viajes/servicio");
    const r = await guardarViaje(ida({ tieneRetorno: "SI", retornoDestinoId: String(ctx.base) }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const ret = await prisma.viaje.findFirstOrThrow({ where: { viajeIdaId: r.id } });
    await expect(anularViajes([r.id], "", actor)).rejects.toThrow(/motivo/);
    // La ida sola no: tiene su retorno vigente
    await expect(anularViajes([r.id], "duplicado", actor)).rejects.toThrow(/retorno/);
    // Un viaje liquidado no se anula, y con él no se anula ninguno
    const otro = await guardarViaje(ida({ unidadId: String(ctx.u2), choferId: String(ctx.chofer2), tieneRetorno: "NO" }), null, actor);
    if (!otro.ok) throw new Error(JSON.stringify(otro.errores));
    const liq = await prisma.liquidacion.create({ data: { numero: 99, choferId: ctx.chofer2, desde: new Date("2026-09-01T00:00:00Z"), hasta: new Date("2026-09-30T00:00:00Z"), estado: "APROBADA" } as never });
    await prisma.viaje.update({ where: { id: otro.id }, data: { liquidacionId: liq.id } });
    await expect(anularViajes([ret.id, r.id, otro.id], "duplicado", actor)).rejects.toThrow(/No se anuló ningún viaje.*liquidación/);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("EN_VIAJE");
    // Ida y retorno juntos: quedan anulados (no se borran), con el motivo, y el equipo vuelve a Disponible
    expect(await anularViajes([ret.id, r.id], "duplicado", actor)).toBe(2);
    const vs = await prisma.viaje.findMany({ where: { id: { in: [r.id, ret.id] } }, include: { historial: { orderBy: { id: "desc" }, take: 1 } } });
    expect(vs.map((v) => [v.estado, v.historial[0].observacion])).toEqual([["CANCELADO", "Anulado: duplicado"], ["CANCELADO", "Anulado: duplicado"]]);
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
    await expect(anularViajes([r.id], "otra vez", actor)).rejects.toThrow(/ya está anulado/);
    // Un viaje finalizado también se anula
    const fin = await guardarViaje(ida({ tieneRetorno: "NO", toneladasDestino: "30", fecha: "2026-09-21" }), null, actor);
    if (!fin.ok) throw new Error(JSON.stringify(fin.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: fin.id } })).estado).toBe("FINALIZADO");
    expect(await anularViajes([fin.id], "importado dos veces", actor)).toBe(1);
  });

  it("km CTG/RTO y km reales (FB-109)", async () => {
    const r = await guardarViaje(ida({ kmCargados: "320", kmReales: "345" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v.kmCargados, v.kmReales]).toEqual([320, 345]);
    // Se pueden borrar los km reales sin tocar los CTG/RTO
    const r2 = await guardarViaje(ida({ kmCargados: "320", kmReales: "" }), r.id, actor);
    if (!r2.ok) throw new Error(JSON.stringify(r2.errores));
    const v2 = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } });
    expect([v2.kmCargados, v2.kmReales]).toEqual([320, null]);
    const mal = await guardarViaje(ida({ kmReales: "9000" }), null, actor);
    expect(mal.ok === false && mal.errores.kmReales).toMatch(/máximo/);
  });

  it("los viajes de la propia empresa no se facturan (FB-053)", async () => {
    const { viajesFacturables, emitirComprobanteCliente } = await import("@/lib/finanzas/ventas");
    const propia = await prisma.cliente.create({ data: { razonSocial: "Campo Fértil SRL", interno: true } });
    const r = await guardarViaje(ida({ clienteId: String(propia.id), toneladasDestino: "29" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("FINALIZADO");
    expect(await viajesFacturables(propia.id)).toHaveLength(0);
    const f = await emitirComprobanteCliente({ tipo: "FACTURA", letra: "A", puntoVenta: "1", numero: "", fecha: "2026-09-28", vencimiento: "", clienteId: String(propia.id), concepto: "", otrosImpuestos: "", comprobanteAsociadoId: "", viajeIds: [String(r.id)], alicuotaViajes: "21", lineas: [] }, actor);
    expect(f.ok).toBe(false);
  });

  it("no permite el mismo equipo, tractor o chofer en dos viajes en curso, ni origen = destino", async () => {
    // FB-205: si el anterior ya cargó y solo espera la descarga, el nuevo viaje se puede cargar igual
    const cargado = await guardarViaje(ida(), null, actor);
    const siguiente = await guardarViaje(ida({ fecha: "2026-09-21" }), null, actor);
    expect(siguiente.ok).toBe(true);
    if (!cargado.ok || !siguiente.ok) return;
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: cargado.id } })).estado).toBe("EN_VIAJE");
    await prisma.viaje.updateMany({ where: { id: { in: [cargado.id, siguiente.id] } }, data: { estado: "CANCELADO" } });
    // Sin las toneladas de origen el anterior todavía no cargó: no se puede duplicar el equipo ni el chofer
    await guardarViaje(ida({ toneladas: "" }), null, actor);
    const r = await guardarViaje(ida({ toneladas: "" }), null, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.unidadId).toMatch(/V-/);
      expect(r.errores.choferId).toMatch(/V-/);
    }
    const r2 = await guardarViaje(ida({ destinoId: String(ctx.base), unidadId: String(ctx.u2), choferId: String(ctx.chofer2) }), null, actor);
    expect(r2.ok).toBe(false);
  });

  it("sugiere las tarifas del último viaje igual; la del chofer, su último viaje o la del cliente", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    const s = await sugerirTarifas({ clienteId: ctx.cli, origenId: ctx.base, destinoId: ctx.puerto, productoId: null, choferId: ctx.chofer, fecha: new Date() });
    expect(s.cliente).toEqual({ modalidad: "POR_TONELADA", valor: "18000" });
    // Tarifa del chofer (monto, FB-033): la de su último viaje en el recorrido
    expect(s.chofer).toEqual({ modalidad: "POR_TONELADA", valor: "1500" });
    // chofer sin viajes: igual a la tarifa del cliente
    expect((await sugerirTarifas({ clienteId: ctx.cli, origenId: ctx.base, destinoId: ctx.puerto, productoId: null, choferId: ctx.chofer2, fecha: new Date() })).chofer).toEqual({ modalidad: "POR_TONELADA", valor: "18000" });
  });
});

describe("viajes: toneladas, estados, gastos y retornos", () => {
  it("estado automático: sin equipo Pendiente, con equipo En viaje, con la descarga Finalizado y el equipo Disponible (FB-031)", async () => {
    const r = await guardarViaje(ida({ unidadId: "", choferId: "" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("PENDIENTE");
    expect((await guardarViaje(ida(), r.id, actor)).ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("EN_VIAJE");
    expect(await estadoEquipo(ctx.camion)).toBe("Cargado");
    // descarga sin toneladas de origen: pide las de origen
    const sinOrigen = await guardarViaje(ida({ toneladas: "", toneladasDestino: "29.5" }), r.id, actor);
    expect(sinOrigen.ok).toBe(false);
    expect((await guardarViaje(ida({ toneladas: "30", toneladasDestino: "29.5" }), r.id, actor)).ok).toBe(true);
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.id }, include: { historial: { orderBy: { id: "asc" } } } });
    expect(v.estado).toBe("FINALIZADO");
    expect([v.toneladas?.toString(), v.toneladasDestino?.toString()]).toEqual(["30", "29.5"]);
    expect(v.importe.toString()).toBe("531000"); // sobre las toneladas de destino
    expect([v.importeChofer.toString(), v.comisionImporte.toString()]).toEqual(["44250", "3540"]); // 29,5 t × 1500; 8 %
    expect(v.historial.map((h) => h.estado)).toEqual(["PENDIENTE", "EN_VIAJE", "FINALIZADO"]);
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
    expect(await estadoEquipo(ctx.tolva)).toBe("Disponible");
    // FB-323: finalizado se puede corregir (hasta que se liquida): sigue finalizado y no mueve el estado del equipo
    expect((await guardarViaje(ida({ toneladas: "30", toneladasDestino: "29.8" }), r.id, actor)).ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).estado).toBe("FINALIZADO");
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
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

  it("el retorno sale con el mismo equipo aunque la ida siga en viaje; cada uno se finaliza con su descarga (FB-039)", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id), toneladas: "28" }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    const estados = async () => (await prisma.viaje.findMany({ where: { id: { in: [r.id, vuelta.id] } }, orderBy: { id: "asc" } })).map((v) => v.estado);
    expect(await estados()).toEqual(["EN_VIAJE", "EN_VIAJE"]);
    // Descarga de la ida: se finaliza la ida, el retorno sigue y el equipo queda En viaje
    expect((await guardarViaje(ida({ toneladasDestino: "29.5" }), r.id, actor)).ok).toBe(true);
    expect(await estados()).toEqual(["FINALIZADO", "EN_VIAJE"]);
    expect(await estadoEquipo(ctx.camion)).toBe("Cargado");
    // Descarga del retorno: recién ahí el equipo queda Disponible
    expect((await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id), toneladas: "28", toneladasDestino: "27.8" }), vuelta.id, actor)).ok).toBe(true);
    expect(await estados()).toEqual(["FINALIZADO", "FINALIZADO"]);
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
    expect(await estadoEquipo(ctx.tolva)).toBe("Disponible");
  });

  it("el retorno queda Pendiente hasta tener las toneladas de origen; el equipo sigue ocupado mientras tanto (FB-041)", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    const datosVuelta = (o: Partial<EntradaViaje> = {}) => ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id), toneladas: "", ...o });
    const vuelta = await guardarViaje(datosVuelta(), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    const estado = async (id: number) => (await prisma.viaje.findUniqueOrThrow({ where: { id } })).estado;
    expect(await estado(vuelta.id)).toBe("PENDIENTE");
    // La ida descarga: el camión no queda Disponible porque lo espera el retorno
    expect((await guardarViaje(ida({ toneladasDestino: "29.5" }), r.id, actor)).ok).toBe(true);
    expect(await estado(r.id)).toBe("FINALIZADO");
    expect(await estadoEquipo(ctx.camion)).toBe("Cargado");
    // Y otro viaje no puede tomar ese equipo
    expect((await guardarViaje(ida({ destinoId: String(ctx.sinZona) }), null, actor)).ok).toBe(false);
    // Con las toneladas de origen pasa a En viaje; con la descarga, Finalizado y el equipo libre
    expect((await guardarViaje(datosVuelta({ toneladas: "28" }), vuelta.id, actor)).ok).toBe(true);
    expect(await estado(vuelta.id)).toBe("EN_VIAJE");
    expect((await guardarViaje(datosVuelta({ toneladas: "28", toneladasDestino: "27.9" }), vuelta.id, actor)).ok).toBe(true);
    expect(await estado(vuelta.id)).toBe("FINALIZADO");
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
  });

  it("vuelve sin carga y cancelar un retorno deja la ida con retorno anulado", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error();
    await marcarRetorno(r.id, "SIN_RETORNO", actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("SIN_RETORNO");
    await marcarRetorno(r.id, "PENDIENTE", actor);
    await cambiarEstadoViaje(r.id, "FINALIZADO", actor);
    const vuelta = await guardarViaje(ida({ origenId: String(ctx.puerto), destinoId: String(ctx.base), viajeIdaId: String(r.id) }), null, actor);
    if (!vuelta.ok) throw new Error(JSON.stringify(vuelta.errores));
    await cambiarEstadoViaje(vuelta.id, "CANCELADO", actor, { observacion: "se cayó la carga" });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.id } })).retornoEstado).toBe("ANULADO"); // FB-047
    expect(await estadoEquipo(ctx.camion)).toBe("Disponible");
  });
});

describe("FB-140: ningún equipo «En viaje» sin viaje en curso", () => {
  it("el tablero repara los equipos que quedaron «En viaje» sin viaje en curso", async () => {
    const r = await guardarViaje(ida(), null, actor);
    if (!r.ok) throw new Error("no guardó");
    // Un camión que quedó «En viaje» sin viaje (datos viejos) se repara; uno con viaje en curso no se toca
    const enViaje = await prisma.estadoEquipo.findFirstOrThrow({ where: { nombre: "En viaje" } });
    await prisma.equipo.update({ where: { id: ctx.camion2 }, data: { estadoId: enViaje.id } });
    expect(await repararEquiposSinViaje(actor)).toBe(1);
    expect([await estadoEquipo(ctx.camion2), await estadoEquipo(ctx.camion)]).toEqual(["Disponible", "Cargado"]);
    expect(await repararEquiposSinViaje(actor)).toBe(0);
  });
});

describe("FB-211: viajes pendientes de completar", () => {
  it("lista lo que falta: toneladas, descarga, tarifa y CTG", async () => {
    const { faltantesViaje } = await import("@/lib/viajes/calculos");
    expect(faltantesViaje({ toneladas: null, toneladasDestino: null, tarifaValor: null, cartaPorte: "" })).toEqual(["toneladas de origen", "descarga", "tarifa", "CTG / remito"]);
    expect(faltantesViaje({ toneladas: "30", toneladasDestino: null, tarifaValor: "18000", cartaPorte: "123" })).toEqual(["descarga"]);
    expect(faltantesViaje({ toneladas: "30", toneladasDestino: "29.5", tarifaValor: null, importeManual: true, cartaPorte: "123" })).toEqual([]);
  });
});
