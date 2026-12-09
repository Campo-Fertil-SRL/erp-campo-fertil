import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { agregarChoferFletero, agregarEquipoFletero, asignarEquipoChoferFletero, datosFleteros, quitarDeFletero } from "@/lib/flota/fleteros";
import { crear } from "@/lib/entidades/servicio";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { guardarViaje } from "@/lib/viajes/servicio";
import { adminId, limpiar } from "./helpers";

describe("FB-313: choferes y equipos de fleteros; CUIT / CUIL sin repetir", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("no se repite el CUIT de fleteros (ni con proveedores) ni el CUIL de choferes", async () => {
    const fle = obtenerEntidad("fleteros")!, pro = obtenerEntidad("proveedores")!, cho = obtenerEntidad("choferes")!;
    expect(await crear(fle, { razonSocial: "Transportes Gómez", cuit: "20-12345678-6" }, actor)).toMatchObject({ ok: true });
    expect(await crear(fle, { razonSocial: "Otro", cuit: "20123456786" }, actor)).toMatchObject({ ok: false, errores: { cuit: expect.stringMatching(/Ya hay un fletero.*Transportes Gómez/) } });
    expect(await crear(pro, { razonSocial: "Proveedor X", cuit: "20-12345678-6" }, actor)).toMatchObject({ ok: false, errores: { cuit: expect.any(String) } });
    const rc = await crear(cho, { apellido: "Pérez", nombre: "Juan", dni: "30111222", cuil: "20-30111222-0", estado: "ACTIVO" } as never, actor); if (!rc.ok) throw new Error(JSON.stringify(rc));
    expect(await crear(cho, { apellido: "Gómez", nombre: "Raúl", dni: "30111333", cuil: "20301112220", estado: "ACTIVO" } as never, actor)).toMatchObject({ ok: false, errores: { cuil: expect.stringMatching(/Ya hay un chofer con este CUIL \(Pérez, Juan\)/) } });
  });

  it("choferes y equipos del fletero; el CUIL no se repite; se usan en el viaje", async () => {
    const f = await prisma.proveedor.create({ data: { razonSocial: "Transportes Gómez", esFletero: true } });
    await prisma.chofer.create({ data: { apellido: "Pérez", nombre: "Juan", dni: "30111222", cuil: "20301112220" } });
    expect(await agregarChoferFletero(f.id, { nombre: "", cuil: "" }, actor)).toMatchObject({ ok: false });
    expect(await agregarChoferFletero(f.id, { nombre: "Luis Sosa", cuil: "123" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/CUIL inválido/) });
    expect(await agregarChoferFletero(f.id, { nombre: "Otro", cuil: "20-30111222-0" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/chofer propio/) });
    expect(await agregarChoferFletero(f.id, { nombre: "  Luis   Sosa ", cuil: "20-12345678-6" }, actor)).toEqual({ ok: true });
    expect(await agregarChoferFletero(f.id, { nombre: "Repetido", cuil: "20123456786" }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/Luis Sosa/) });
    expect(await agregarEquipoFletero(f.id, { dominio: "ab 123 cd", acoplado: "AC456EF" }, actor)).toEqual({ ok: true });
    expect(await agregarEquipoFletero(f.id, { dominio: "AB123CD" }, actor)).toMatchObject({ ok: false });
    expect(await datosFleteros()).toEqual({ [String(f.id)]: { choferes: [{ nombre: "Luis Sosa", cuil: "20123456786", dominio: "" }], equipos: [{ dominio: "AB123CD", acoplado: "AC456EF" }] } });
    // En el viaje: CUIL del chofer del fletero (válido)
    const cli = await prisma.cliente.create({ data: { razonSocial: "Cargill" } });
    const [o, d] = [await prisma.lugar.create({ data: { nombre: "O" } }), await prisma.lugar.create({ data: { nombre: "D" } })];
    const base = { fecha: "2026-12-03", clienteId: String(cli.id), origenId: String(o.id), destinoId: String(d.id), tipoTransporte: "CONTRATADO", transportistaId: String(f.id), fleteroDominio: "AB123CD", fleteroAcoplado: "AC456EF", fleteroChofer: "Luis Sosa" };
    expect(await guardarViaje({ ...base, fleteroChoferCuil: "123" } as never, null, actor)).toMatchObject({ ok: false, errores: { fleteroChoferCuil: expect.any(String) } });
    expect(await guardarViaje({ ...base, fleteroChoferCuil: "20-12345678-6" } as never, null, actor)).toMatchObject({ ok: true });
    expect((await prisma.viaje.findFirstOrThrow()).fleteroChoferCuil).toBe("20123456786");
    // Quitar
    const c = await prisma.choferFletero.findFirstOrThrow();
    await quitarDeFletero("chofer", c.id, actor);
    expect((await datosFleteros())[String(f.id)].choferes).toEqual([]);
  });

  it("FB-349: el equipo que maneja cada chofer del fletero", async () => {
    const f = await prisma.proveedor.create({ data: { razonSocial: "Fletes A", esFletero: true } });
    const g = await prisma.proveedor.create({ data: { razonSocial: "Fletes B", esFletero: true } });
    await agregarEquipoFletero(f.id, { dominio: "AA111AA", acoplado: "AX111AA" }, actor);
    await agregarEquipoFletero(g.id, { dominio: "BB222BB" }, actor);
    const [ea, eb] = [await prisma.equipoFletero.findFirstOrThrow({ where: { proveedorId: f.id } }), await prisma.equipoFletero.findFirstOrThrow({ where: { proveedorId: g.id } })];
    expect(await agregarChoferFletero(f.id, { nombre: "Juan", equipoId: String(eb.id) }, actor)).toMatchObject({ ok: false, error: expect.stringMatching(/no es de este fletero/) });
    expect(await agregarChoferFletero(f.id, { nombre: "Juan", equipoId: String(ea.id) }, actor)).toEqual({ ok: true });
    expect(await agregarChoferFletero(f.id, { nombre: "Rosa" }, actor)).toEqual({ ok: true });
    expect((await datosFleteros())[String(f.id)].choferes).toEqual([{ nombre: "Juan", cuil: "", dominio: "AA111AA" }, { nombre: "Rosa", cuil: "", dominio: "" }]);
    const rosa = await prisma.choferFletero.findFirstOrThrow({ where: { nombre: "Rosa" } });
    expect(await asignarEquipoChoferFletero(rosa.id, String(eb.id), actor)).toMatchObject({ ok: false });
    expect(await asignarEquipoChoferFletero(rosa.id, String(ea.id), actor)).toMatchObject({ ok: true });
    expect(await asignarEquipoChoferFletero(rosa.id, "", actor)).toMatchObject({ ok: true });
    expect((await prisma.choferFletero.findUniqueOrThrow({ where: { id: rosa.id } })).equipoId).toBeNull();
    // Quitar el equipo lo saca de sus choferes
    await quitarDeFletero("equipo", ea.id, actor);
    expect((await datosFleteros())[String(f.id)].choferes[0]).toEqual({ nombre: "Juan", cuil: "", dominio: "" });
  });
});
