import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje } from "@/lib/viajes/servicio";
import { filasTurnos, guardarTurnosOrigen, numerarOrigen, porOrigen, rangoTurnos, viajesDelDia, viajesTurnos } from "@/lib/viajes/turnos";
import { adminId, limpiar } from "./helpers";

describe("FB-303/304: fletero a mano y turnos / cupos", () => {
  let actor = 0;
  let base: Record<string, string> = {};
  beforeEach(async () => {
    await limpiar(); actor = await adminId();
    const cli = await prisma.cliente.create({ data: { razonSocial: "Cargill" } });
    const [o, d] = [await prisma.lugar.create({ data: { nombre: "Campo X" } }), await prisma.lugar.create({ data: { nombre: "Puerto Timbúes" } })];
    const fletero = await prisma.proveedor.create({ data: { razonSocial: "Transportes Gómez" } });
    base = { fecha: "2026-11-30", clienteId: String(cli.id), origenId: String(o.id), destinoId: String(d.id), tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "10000", tipoTransporte: "CONTRATADO", transportistaId: String(fletero.id) };
  });

  it("FB-303: con fletero se carga a mano el dominio y el chofer; con equipo propio no se guardan", async () => {
    expect(await guardarViaje({ ...base, fleteroDominio: "x" } as never, null, actor)).toMatchObject({ ok: false, errores: { fleteroDominio: expect.any(String) } });
    const r = await guardarViaje({ ...base, fleteroDominio: "ab 123-cd", fleteroAcoplado: "AC456EF", fleteroChofer: "  Juan   Pérez " } as never, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const v = await prisma.viaje.findFirstOrThrow();
    expect([v.fleteroDominio, v.fleteroAcoplado, v.fleteroChofer]).toEqual(["AB123CD", "AC456EF", "Juan Pérez"]);
    const p = await guardarViaje({ ...base, tipoTransporte: "PROPIO", transportistaId: "", fleteroDominio: "AB123CD", fleteroChofer: "Juan" } as never, null, actor);
    if (!p.ok) throw new Error(JSON.stringify(p));
    const w = await prisma.viaje.findFirstOrThrow({ where: { tipoTransporte: "PROPIO" } });
    expect([w.fleteroDominio, w.fleteroChofer]).toEqual([null, null]);
  });

  it("FB-304/305: turnos correlativos por día y por origen; se corrigen a mano sin repetir; Excel", async () => {
    const otroOrigen = await prisma.lugar.create({ data: { nombre: "Acopio Norte" } });
    const crear = async (extra: Record<string, string> = {}) => { const r = await guardarViaje({ ...base, ...extra } as never, null, actor); if (!r.ok) throw new Error(JSON.stringify(r)); };
    await crear({ fleteroDominio: "AB123CD", fleteroChofer: "Juan Pérez" }); await crear(); await crear();
    await crear({ origenId: String(otroOrigen.id) }); await crear({ origenId: String(otroOrigen.id) });
    await crear({ fecha: "2026-12-01" }); // otro día: no entra
    const ids = (await prisma.viaje.findMany({ orderBy: { id: "asc" } })).map((v) => v.id);
    const oCampo = Number(base.origenId);
    let grupos = porOrigen(await viajesDelDia("2026-11-30"));
    expect(grupos.map((g) => [g.origen, g.viajes.length])).toEqual([["Acopio Norte", 2], ["Campo X", 3]]);
    // Numerar cada origen: 1, 2, 3 y 1, 2
    expect(await numerarOrigen("2026-11-30", oCampo, actor)).toEqual({ ok: true });
    expect(await numerarOrigen("2026-11-30", otroOrigen.id, actor)).toEqual({ ok: true });
    grupos = porOrigen(await viajesDelDia("2026-11-30"));
    expect(grupos.map((g) => g.viajes.map((v) => v.turnoNumero))).toEqual([[1, 2], [1, 2, 3]]);
    // A mano: invertir el orden en Campo X; repetido no deja
    expect(await guardarTurnosOrigen("2026-11-30", oCampo, [{ id: ids[0], numero: "2" }, { id: ids[1], numero: "2" }, { id: ids[2], numero: "1" }], actor)).toMatchObject({ ok: false, error: expect.stringMatching(/repetido/) });
    expect(await guardarTurnosOrigen("2026-11-30", oCampo, [{ id: ids[0], numero: "x" }, { id: ids[1], numero: "1" }, { id: ids[2], numero: "2" }], actor)).toMatchObject({ ok: false });
    expect(await guardarTurnosOrigen("2026-11-30", oCampo, [{ id: ids[0], numero: "3", hora: "10:00", cupo: "CUP-9" }, { id: ids[1], numero: "2" }, { id: ids[2], numero: "1" }], actor)).toEqual({ ok: true });
    // Un viaje de otro origen no se puede mezclar
    expect(await guardarTurnosOrigen("2026-11-30", oCampo, [{ id: ids[3], numero: "4" }], actor)).toMatchObject({ ok: false });
    const vs = await viajesDelDia("2026-11-30");
    expect(porOrigen(vs)[1].viajes.map((v) => [v.id, v.turnoNumero])).toEqual([[ids[2], 1], [ids[1], 2], [ids[0], 3]]);
    // «Numerar» respeta el orden actual
    expect(await numerarOrigen("2026-11-30", oCampo, actor)).toEqual({ ok: true });
    expect(porOrigen(await viajesDelDia("2026-11-30"))[1].viajes.map((v) => v.id)).toEqual([ids[2], ids[1], ids[0]]);
    const filas = filasTurnos(vs);
    expect(filas[0].slice(0, 3)).toEqual(["Fecha", "Origen", "Turno N°"]);
    expect(filas.slice(1).map((f) => [f[1], f[2]])).toEqual([["Acopio Norte", 1], ["Acopio Norte", 2], ["Campo X", 1], ["Campo X", 2], ["Campo X", 3]]);
    expect(filas[5]).toEqual(expect.arrayContaining(["10:00", "CUP-9", "AB123CD", "Juan Pérez"]));
    // Un N° vacío saca el turno; los anulados no aparecen
    expect(await guardarTurnosOrigen("2026-11-30", otroOrigen.id, [{ id: ids[3], numero: "" }, { id: ids[4], numero: "1" }], actor)).toEqual({ ok: true });
    await cambiarEstadoViaje(ids[4], "CANCELADO", actor);
    expect(porOrigen(await viajesDelDia("2026-11-30"))[0].viajes.map((v) => [v.id, v.turnoNumero])).toEqual([[ids[3], null]]);
  });

  it("FB-310: rango de fechas y filtros por cliente, campo y producto", async () => {
    expect(rangoTurnos({}, "2026-12-03")).toEqual({ desde: "2026-12-03", hasta: "2026-12-03" });
    expect(rangoTurnos({ dia: "2026-12-01" }, "2026-12-03")).toEqual({ desde: "2026-12-01", hasta: "2026-12-01" });
    expect(rangoTurnos({ desde: "2026-12-05", hasta: "2026-12-01" }, "2026-12-03")).toEqual({ desde: "2026-12-05", hasta: "2026-12-05" });
    expect(rangoTurnos({ desde: "2026-01-01", hasta: "2026-12-31" }, "2026-12-03").hasta).toBe("2026-04-02");
    const campo = await prisma.campo.create({ data: { nombre: "Campo X" } }); // mismo nombre que el origen
    const maiz = await prisma.productoCarga.upsert({ where: { nombre: "Maíz" }, update: {}, create: { nombre: "Maíz" } });
    const otroCli = await prisma.cliente.create({ data: { razonSocial: "ACA" } });
    const crear = async (extra: Record<string, string>) => { const r = await guardarViaje({ ...base, ...extra } as never, null, actor); if (!r.ok) throw new Error(JSON.stringify(r)); };
    await crear({ fecha: "2026-12-01" });
    await crear({ fecha: "2026-12-02", productoId: String(maiz.id) });
    await crear({ fecha: "2026-12-02", clienteId: String(otroCli.id) });
    await crear({ fecha: "2026-12-10" });
    const r = { desde: "2026-12-01", hasta: "2026-12-05" };
    expect((await viajesTurnos(r)).length).toBe(3);
    expect(porOrigen(await viajesTurnos(r)).map((g) => [g.dia, g.viajes.length])).toEqual([["2026-12-01", 1], ["2026-12-02", 2]]);
    expect((await viajesTurnos({ ...r, producto: String(maiz.id) })).length).toBe(1);
    expect((await viajesTurnos({ ...r, cliente: String(otroCli.id) })).length).toBe(1);
    expect((await viajesTurnos({ ...r, campo: String(campo.id) })).length).toBe(3); // por el nombre del origen
    const otroCampo = await prisma.campo.create({ data: { nombre: "Otro" } });
    expect((await viajesTurnos({ ...r, campo: String(otroCampo.id) })).length).toBe(0);
  });
});
