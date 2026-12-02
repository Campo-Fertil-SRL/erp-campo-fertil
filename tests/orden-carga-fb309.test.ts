import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularOrdenCarga, crearOrdenCarga, CLIENTE_A_COMPLETAR } from "@/lib/viajes/ordenCarga";
import { guardarViaje } from "@/lib/viajes/servicio";
import { viajesDelDia, filasTurnos } from "@/lib/viajes/turnos";
import { adminId, limpiar } from "./helpers";

describe("FB-309: orden de carga → viaje a completar", () => {
  let actor = 0, campo = 0, destino = 0, soja = 0, fletero = 0;
  beforeEach(async () => {
    await limpiar(); actor = await adminId();
    campo = (await prisma.campo.create({ data: { nombre: "La Elvira" } })).id;
    destino = (await prisma.lugar.create({ data: { nombre: "Puerto Timbúes" } })).id;
    soja = (await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } })).id;
    fletero = (await prisma.proveedor.create({ data: { razonSocial: "Transportes Gómez", esFletero: true } as never })).id;
  });
  const base = () => ({ fecha: "2026-12-03", campoId: String(campo), productoId: String(soja), destinoId: String(destino), tipoEquipo: "BATEA", contratista: "Cosechas Pérez" });

  it("valida, crea el viaje con fecha, campo (origen), cereal, transporte, kilos y turno, y queda a completar", async () => {
    expect(await crearOrdenCarga({ fecha: "x" }, actor)).toMatchObject({ ok: false, errores: { fecha: expect.any(String), campoId: expect.any(String), productoId: expect.any(String), destinoId: expect.any(String), tipoTransporte: expect.any(String), tipoEquipo: expect.any(String) } });
    expect(await crearOrdenCarga({ ...base(), tipoTransporte: "CONTRATADO" }, actor)).toMatchObject({ ok: false, errores: { transportistaId: expect.any(String) } });
    const r = await crearOrdenCarga({ ...base(), tipoTransporte: "CONTRATADO", transportistaId: String(fletero), patente: "ab 123 cd", choferTexto: "Juan Pérez", hora: "07:30", turno: "1", kilosOrigen: "30.250" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const v = await prisma.viaje.findUniqueOrThrow({ where: { id: r.viajeId }, include: { origen: true, cliente: true, ordenCarga: true } });
    expect([v.fecha.toISOString().slice(0, 10), v.origen.nombre, v.destinoId, v.productoId, v.tipoTransporte, v.transportistaId, v.fleteroDominio, v.fleteroChofer, Number(v.toneladas), v.mercaderiaPropia, v.campoId, v.turnoNumero, v.turnoHora, v.aCompletar, v.cliente.razonSocial])
      .toEqual(["2026-12-03", "La Elvira", destino, soja, "CONTRATADO", fletero, "AB123CD", "Juan Pérez", 30.25, true, campo, 1, "07:30", true, CLIENTE_A_COMPLETAR]);
    expect(v.ordenCarga).toMatchObject({ numero: r.numero, tipoEquipo: "BATEA", contratista: "Cosechas Pérez" });
    // El turno 1 de ese campo ese día ya está tomado
    expect(await crearOrdenCarga({ ...base(), tipoTransporte: "CONTRATADO", transportistaId: String(fletero), turno: "1" }, actor)).toMatchObject({ ok: false, errores: { turno: expect.stringMatching(/ya lo tiene/) } });
    // En Turnos / cupos aparece con su orden; en el Excel, el cliente dice «A completar»
    const vs = await viajesDelDia("2026-12-03");
    expect(vs.map((x) => x.ordenCarga?.numero)).toEqual([r.numero]);
    expect(filasTurnos(vs)[1]).toEqual(expect.arrayContaining(["A completar", "Batea", "Cosechas Pérez", 30250]));
    // Para completarlo hay que elegir el cliente real
    const editar = { fecha: "2026-12-03", clienteId: String(v.clienteId), origenId: String(v.origenId), destinoId: String(destino), productoId: String(soja), toneladas: "30.25", tipoTransporte: "CONTRATADO", transportistaId: String(fletero) };
    expect(await guardarViaje(editar as never, v.id, actor)).toMatchObject({ ok: false, errores: { clienteId: expect.any(String) } });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Cargill" } });
    expect(await guardarViaje({ ...editar, clienteId: String(cli.id) } as never, v.id, actor)).toMatchObject({ ok: true });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v.id } })).aCompletar).toBe(false);
  });

  it("anular la orden anula su viaje", async () => {
    const r = await crearOrdenCarga({ ...base(), tipoTransporte: "CONTRATADO", transportistaId: String(fletero) }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await anularOrdenCarga(r.ordenId, actor)).toEqual({ ok: true });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: r.viajeId } })).estado).toBe("CANCELADO");
    expect(await anularOrdenCarga(r.ordenId, actor)).toMatchObject({ ok: false });
  });
});
