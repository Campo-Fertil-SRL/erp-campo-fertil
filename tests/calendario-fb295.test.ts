import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularEvento, guardarEvento, itemsDelMes, mesValido, rangoMes } from "@/lib/calendario";
import { adminId, limpiar } from "./helpers";

describe("FB-295: calendario", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); await prisma.eventoCalendario.deleteMany({}); actor = await adminId(); });

  it("eventos: alta, validación, edición y anulación", async () => {
    expect(await guardarEvento({ fecha: "x", titulo: "" }, null, actor)).toMatchObject({ ok: false, errores: { fecha: expect.any(String), titulo: expect.any(String) } });
    expect(await guardarEvento({ fecha: "2026-12-10", hora: "25:00", titulo: "a" }, null, actor)).toMatchObject({ ok: false, errores: { hora: expect.any(String) } });
    const r = await guardarEvento({ fecha: "2026-12-10", hora: "09:30", titulo: "Reunión con el contador" }, null, actor);
    if (!r.ok) throw new Error();
    const todo = { permisos: ["calendario.ver"] };
    expect((await itemsDelMes("2026-12", todo)).map((x) => [x.dia, x.tipo, x.hora, x.titulo])).toEqual([["2026-12-10", "EVENTO", "09:30", "Reunión con el contador"]]);
    expect(await itemsDelMes("2026-11", todo)).toEqual([]);
    expect(await guardarEvento({ fecha: "2026-12-11", titulo: "Reunión (movida)" }, r.id, actor)).toMatchObject({ ok: true });
    expect((await itemsDelMes("2026-12", todo)).map((x) => [x.dia, x.hora ?? null, x.titulo])).toEqual([["2026-12-11", null, "Reunión (movida)"]]);
    expect(await anularEvento(r.id, actor)).toMatchObject({ ok: true, fecha: "2026-12-11" });
    expect(await itemsDelMes("2026-12", todo)).toEqual([]);
    expect(await prisma.auditoria.count({ where: { modulo: "calendario" } })).toBe(3);
  });

  it("vencimientos del mes según los permisos; los pasados quedan marcados como vencidos", async () => {
    const ch = await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", licenciaVencimiento: new Date("2026-12-05") } });
    const comp = await prisma.cliente.create({ data: { razonSocial: "Cargill" } });
    const soja = await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    await prisma.contratoCereal.create({ data: { numero: "C-1", fecha: new Date("2026-10-01"), compradorId: comp.id, productoId: soja.id, toneladas: "100", entregaHasta: new Date("2026-12-20") } as never });
    const conTodo = { permisos: ["calendario.ver", "choferes.ver", "planta.ver"] };
    const hoy = new Date("2026-12-10T12:00:00Z");
    expect((await itemsDelMes("2026-12", conTodo, hoy)).map((x) => [x.dia, x.origen, x.vencido])).toEqual([["2026-12-05", "Licencia", true], ["2026-12-20", "Entrega de contrato", false]]);
    // Sin permiso de choferes no ve la licencia
    expect((await itemsDelMes("2026-12", { permisos: ["calendario.ver", "planta.ver"] }, hoy)).map((x) => x.origen)).toEqual(["Entrega de contrato"]);
    expect((await itemsDelMes("2026-12", conTodo, hoy)).find((x) => x.origen === "Licencia")?.href).toBe(`/choferes/${ch.id}`);
  });

  it("mes válido y rango", () => {
    expect(mesValido("2026-13")).toMatch(/^\d{4}-\d{2}$/);
    expect(mesValido("2026-02")).toBe("2026-02");
    const r = rangoMes("2026-12");
    expect([r.desde.toISOString().slice(0, 10), r.hasta.toISOString().slice(0, 10)]).toEqual(["2026-12-01", "2027-01-01"]);
  });
});
