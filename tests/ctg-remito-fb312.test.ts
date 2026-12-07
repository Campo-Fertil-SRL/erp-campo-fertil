import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cambiarEstadoViaje, cartasPorteRepetidas, viajesRepetidos, guardarViaje } from "@/lib/viajes/servicio";
import { claveCartaPorte, esCtg } from "@/lib/viajes/calculos";
import { adminId, limpiar } from "./helpers";

describe("FB-312: CTG única y remito único por cliente", () => {
  let actor = 0, a = 0, b = 0, o = 0, d = 0;
  beforeEach(async () => {
    await limpiar(); actor = await adminId();
    a = (await prisma.cliente.create({ data: { razonSocial: "Cargill" } })).id;
    b = (await prisma.cliente.create({ data: { razonSocial: "ACA" } })).id;
    o = (await prisma.lugar.create({ data: { nombre: "Campo" } })).id;
    d = (await prisma.lugar.create({ data: { nombre: "Puerto" } })).id;
  });
  const viaje = (clienteId: number, cartaPorte: string) => guardarViaje({ fecha: "2026-12-03", clienteId: String(clienteId), origenId: String(o), destinoId: String(d), cartaPorte } as never, null, actor);

  it("CTG vs remito", () => {
    expect([esCtg("10100012345"), esCtg("101-0001-2345"), esCtg("0001-00012345"), esCtg("12345"), esCtg("R 15")]).toEqual([true, true, true, false, false]);
    expect(claveCartaPorte("101-0001-2345")).toBe("10100012345");
    expect(claveCartaPorte(" r  15 ")).toBe("R 15");
  });

  it("la CTG no se repite en ningún cliente; el remito sí entre clientes, no en el mismo", async () => {
    const v1 = await viaje(a, "10100012345");
    expect(v1).toMatchObject({ ok: true });
    expect(await viaje(b, "101 0001 2345")).toMatchObject({ ok: false, errores: { cartaPorte: expect.stringMatching(/CTG 10100012345 ya está cargada en el viaje V-00001 \(Cargill\)/) } });
    expect(await viaje(a, "10100012345")).toMatchObject({ ok: false });
    // Remito: otro cliente sí, el mismo no
    expect(await viaje(a, "R-15")).toMatchObject({ ok: true });
    expect(await viaje(b, "R-15")).toMatchObject({ ok: true });
    expect(await viaje(a, "r-15")).toMatchObject({ ok: false, errores: { cartaPorte: expect.stringMatching(/remito r-15 ya está cargado para este cliente/i) } });
    // Editar el mismo viaje no choca consigo mismo; un viaje anulado no cuenta
    if (!v1.ok) throw new Error();
    expect(await guardarViaje({ fecha: "2026-12-03", clienteId: String(a), origenId: String(o), destinoId: String(d), cartaPorte: "10100012345", observaciones: "x" } as never, v1.id, actor)).toMatchObject({ ok: true });
    await cambiarEstadoViaje(v1.id, "CANCELADO", actor);
    expect(await viaje(b, "10100012345")).toMatchObject({ ok: true });
  });

  it("avisa los repetidos que ya estaban cargados", async () => {
    await viaje(a, "10100099999");
    const v = await prisma.viaje.findFirstOrThrow();
    await prisma.viaje.create({ data: { fecha: v.fecha, clienteId: b, origenId: o, destinoId: d, cartaPorte: "101-0009-9999" } });
    expect(await cartasPorteRepetidas()).toEqual([{ clave: "10100099999", tipo: "CTG", viajes: "V-00001, V-00002", cantidad: 2 }]);
  });

  it("FB-329: marca cada viaje repetido con los otros viajes (CTG en cualquier cliente; remito en el mismo)", async () => {
    await viaje(a, "10100099999");
    await viaje(a, "R-55");
    await viaje(b, "R-55"); // otro cliente: no es repetido
    const v = await prisma.viaje.findFirstOrThrow({ orderBy: { id: "asc" } });
    const c1 = await prisma.viaje.create({ data: { fecha: v.fecha, clienteId: b, origenId: o, destinoId: d, cartaPorte: "101-0009-9999" } });
    const c2 = await prisma.viaje.create({ data: { fecha: v.fecha, clienteId: a, origenId: o, destinoId: d, cartaPorte: "r-55 " } });
    await prisma.viaje.create({ data: { fecha: v.fecha, clienteId: a, origenId: o, destinoId: d, cartaPorte: "10100099999", estado: "CANCELADO" } }); // anulado: no cuenta
    const r = await viajesRepetidos();
    expect([...r.keys()].length).toBe(4);
    expect(r.get(v.id)).toMatchObject({ tipo: "CTG", otros: [{ id: c1.id }] });
    expect(r.get(c2.id)).toMatchObject({ tipo: "Remito", otros: [expect.objectContaining({ numero: expect.any(Number) })] });
    expect((await viajesRepetidos([c1.id])).size).toBe(1);
  });
});
