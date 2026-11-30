import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje, cambiarEstadoViaje } from "@/lib/viajes/servicio";
import { filasTurnos, guardarTurno, viajesParaTurnos } from "@/lib/viajes/turnos";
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

  it("FB-304: turno por viaje (valida), listado de viajes sin terminar y Excel", async () => {
    const a = await guardarViaje({ ...base, fleteroDominio: "AB123CD", fleteroChofer: "Juan Pérez" } as never, null, actor);
    const b = await guardarViaje({ ...base } as never, null, actor);
    if (!a.ok || !b.ok) throw new Error();
    const [va, vb] = await prisma.viaje.findMany({ orderBy: { id: "asc" } });
    expect(await guardarTurno(va.id, { hora: "08:00" }, actor)).toMatchObject({ ok: false });
    expect(await guardarTurno(va.id, { fecha: "2026-12-02", hora: "25:00" }, actor)).toMatchObject({ ok: false });
    expect(await guardarTurno(va.id, { fecha: "2026-12-02", hora: "08:30", cupo: " CUP-123 " }, actor)).toEqual({ ok: true });
    let vs = await viajesParaTurnos();
    expect(vs.map((v) => [v.id, v.turnoCupo])).toEqual([[va.id, "CUP-123"], [vb.id, null]]); // primero los que tienen turno
    expect((await viajesParaTurnos({ sinTurno: "1" })).map((v) => v.id)).toEqual([vb.id]);
    expect((await viajesParaTurnos({ turnoDesde: "2026-12-03" })).map((v) => v.id)).toEqual([]);
    const filas = filasTurnos(vs);
    expect(filas[0][0]).toBe("Fecha turno");
    expect(filas[1].slice(0, 3)).toEqual(["02/12/2026", "08:30", "CUP-123"]);
    expect(filas[1]).toContain("AB123CD");
    expect(filas[1]).toContain("Juan Pérez");
    // Borrar el turno; los anulados no aparecen
    expect(await guardarTurno(va.id, {}, actor)).toEqual({ ok: true });
    await cambiarEstadoViaje(vb.id, "CANCELADO", actor);
    vs = await viajesParaTurnos();
    expect(vs.map((v) => [v.id, v.turnoFecha])).toEqual([[va.id, null]]);
  });
});
