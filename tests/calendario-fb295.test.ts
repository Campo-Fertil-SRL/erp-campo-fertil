import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fechasEvento } from "@/lib/calendario";
import { fijarTransporteMail, guardarConfigMail, separarEmails, type Mensaje } from "@/lib/mail";
import { enviarRecordatorios } from "@/lib/recordatorios";
import { prisma } from "@/lib/db";
import { anularEvento, guardarEvento, itemsDelMes, marcarPagado, mesValido, moverEvento, porPagar, rangoMes } from "@/lib/calendario";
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

  it("FB-296: pagos con importe: total por pagar por día y por mes; marcar pagado lo saca del total", async () => {
    const todo = { permisos: ["calendario.ver"] };
    expect(await guardarEvento({ fecha: "2026-12-10", titulo: "Seguro", importe: "abc" }, null, actor)).toMatchObject({ ok: false, errores: { importe: expect.any(String) } });
    const a = await guardarEvento({ fecha: "2026-12-10", titulo: "Seguros", importe: "1.250.000,50" }, null, actor);
    await guardarEvento({ fecha: "2026-12-10", titulo: "Patente", importe: "300000" }, null, actor);
    await guardarEvento({ fecha: "2026-12-15", titulo: "Cuota tractor", importe: "2500", moneda: "USD" }, null, actor);
    await guardarEvento({ fecha: "2026-12-10", titulo: "Reunión" }, null, actor);
    if (!a.ok) throw new Error();
    const hoy = new Date("2026-12-01T12:00:00Z");
    let items = await itemsDelMes("2026-12", todo, hoy);
    expect(porPagar(items)).toEqual({ ars: 1550000.5, usd: 2500, cantidad: 3 });
    expect(porPagar(items.filter((x) => x.dia === "2026-12-10"))).toEqual({ ars: 1550000.5, usd: 0, cantidad: 2 });
    expect(items.find((x) => x.titulo === "Seguros")).toMatchObject({ origen: "Pago", importe: 1250000.5, moneda: "ARS", pagado: false });
    expect(items.find((x) => x.titulo === "Reunión")).toMatchObject({ origen: "Evento", importe: null });
    expect(await marcarPagado(a.id, true, actor)).toMatchObject({ ok: true });
    items = await itemsDelMes("2026-12", todo, hoy);
    expect(porPagar(items)).toEqual({ ars: 300000, usd: 2500, cantidad: 2 });
    // Un pago sin pagar que ya pasó queda como vencido
    expect((await itemsDelMes("2026-12", todo, new Date("2026-12-20T12:00:00Z"))).find((x) => x.titulo === "Patente")?.vencido).toBe(true);
    const reunion = (await prisma.eventoCalendario.findFirstOrThrow({ where: { titulo: "Reunión" } })).id;
    expect(await marcarPagado(reunion, true, actor)).toMatchObject({ ok: false });
  });
});

describe("FB-297: eventos que se repiten y avisos por mail", () => {
  let actor = 0;
  const enviados: Mensaje[] = [];
  const todo = { permisos: ["calendario.ver"] };
  beforeEach(async () => {
    await limpiar(); await prisma.eventoCalendario.deleteMany({}); actor = await adminId();
    enviados.length = 0;
    process.env.MAIL_DIR = mkdtempSync(path.join(tmpdir(), "erp-mail-"));
    fijarTransporteMail(async (_c, m) => { if (m.para.includes("falla@x.com")) throw new Error("buzón inexistente"); enviados.push(m); });
  });
  afterAll(() => { fijarTransporteMail(null); delete process.env.MAIL_DIR; });
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const dias = (xs: Date[]) => xs.map((x) => x.toISOString().slice(0, 10));

  it("fechas de la repetición: mensual el 31 cae en el último día; semanal; anual; hasta", () => {
    const mensual = { fecha: d("2026-01-31"), repetir: "MENSUAL", repetirHasta: null };
    expect(dias(fechasEvento(mensual, d("2026-02-01"), d("2026-05-01")))).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(dias(fechasEvento({ fecha: d("2026-12-01"), repetir: "SEMANAL", repetirHasta: d("2026-12-22") }, d("2026-12-01"), d("2027-01-01")))).toEqual(["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22"]);
    expect(dias(fechasEvento({ fecha: d("2024-02-29"), repetir: "ANUAL", repetirHasta: null }, d("2027-01-01"), d("2029-01-01")))).toEqual(["2027-02-28", "2028-02-29"]);
    expect(dias(fechasEvento({ fecha: d("2026-12-10"), repetir: null, repetirHasta: null }, d("2026-12-01"), d("2027-01-01")))).toEqual(["2026-12-10"]);
    expect(fechasEvento(mensual, d("2025-01-01"), d("2026-01-01"))).toEqual([]); // antes de empezar
  });

  it("un pago mensual aparece todos los meses y cada fecha se marca pagada por separado", async () => {
    expect(await guardarEvento({ fecha: "2026-12-10", titulo: "x", repetir: "MENSUAL", repetirHasta: "2026-11-01" }, null, actor)).toMatchObject({ ok: false, errores: { repetirHasta: expect.any(String) } });
    const r = await guardarEvento({ fecha: "2026-12-10", titulo: "Alquiler", importe: "500000", repetir: "MENSUAL" }, null, actor);
    if (!r.ok) throw new Error();
    const hoy = new Date("2026-12-01T12:00:00Z");
    expect((await itemsDelMes("2027-03", todo, hoy)).map((x) => [x.dia, x.titulo, x.repite, x.pagado])).toEqual([["2027-03-10", "Alquiler", "cada mes", false]]);
    expect(await marcarPagado(r.id, true, actor, "2027-01-11")).toMatchObject({ ok: false });
    expect(await marcarPagado(r.id, true, actor, "2027-01-10")).toMatchObject({ ok: true, fecha: "2027-01-10" });
    expect(porPagar(await itemsDelMes("2027-01", todo, hoy))).toEqual({ ars: 0, usd: 0, cantidad: 0 });
    expect(porPagar(await itemsDelMes("2027-02", todo, hoy))).toEqual({ ars: 500000, usd: 0, cantidad: 1 });
    expect(await itemsDelMes("2026-11", todo, hoy)).toEqual([]);
  });

  it("aviso por mail: valida los mails; manda una sola vez cuando faltan los días elegidos; no avisa lo ya pagado", async () => {
    expect(separarEmails("a@x.com; B@x.com a@x.com, malo")).toEqual({ validos: ["a@x.com", "b@x.com"], invalidos: ["malo"] });
    expect(await guardarEvento({ fecha: "2026-12-10", titulo: "x", avisoDias: "2", avisoEmails: "malo" }, null, actor)).toMatchObject({ ok: false, errores: { avisoEmails: expect.any(String) } });
    expect(await guardarEvento({ fecha: "2026-12-10", titulo: "x", avisoDias: "2", avisoEmails: "" }, null, actor)).toMatchObject({ ok: false, errores: { avisoEmails: expect.any(String) } });
    await guardarEvento({ fecha: "2026-12-10", hora: "10:00", titulo: "Vence el seguro", importe: "120000", avisoDias: "2", avisoEmails: "jefe@x.com, otro@x.com" }, null, actor);
    const cuota = await guardarEvento({ fecha: "2026-12-05", titulo: "Cuota", importe: "100", repetir: "SEMANAL", avisoDias: "0", avisoEmails: "jefe@x.com" }, null, actor);
    await guardarEvento({ fecha: "2026-12-08", titulo: "Mal", avisoDias: "0", avisoEmails: "falla@x.com" }, null, actor);
    if (!cuota.ok) throw new Error();
    // Sin cuenta de mail configurada no manda nada
    expect(await enviarRecordatorios(new Date("2026-12-08T12:00:00Z"))).toMatchObject({ sinConfig: true, enviados: 0 });
    await guardarConfigMail({ host: "smtp.gmail.com", puerto: "465", usuario: "avisos@x.com", clave: "abcd efgh ijkl mnop" });
    // 7/12: faltan 3 días para el seguro (avisa 2 antes) → nada todavía
    expect(await enviarRecordatorios(new Date("2026-12-07T12:00:00Z"))).toMatchObject({ enviados: 0, errores: 0 });
    // 8/12: seguro (faltan 2) + el evento que falla
    expect(await enviarRecordatorios(new Date("2026-12-08T12:00:00Z"))).toMatchObject({ enviados: 1, errores: 1 });
    expect(enviados[0]).toMatchObject({ para: ["jefe@x.com", "otro@x.com"], asunto: expect.stringContaining("Vence el seguro") });
    expect(enviados[0].texto).toContain("En 2 días");
    expect(enviados[0].texto).toContain("$ 120.000");
    // No se repite
    expect(await enviarRecordatorios(new Date("2026-12-09T12:00:00Z"))).toMatchObject({ enviados: 0 });
    // Cuota semanal: 12/12 se avisa; la del 19/12 ya pagada no se avisa
    await marcarPagado(cuota.id, true, actor, "2026-12-19");
    expect(await enviarRecordatorios(new Date("2026-12-12T12:00:00Z"))).toMatchObject({ enviados: 1 });
    expect(enviados.at(-1)?.texto).toContain("Hoy");
    expect(await enviarRecordatorios(new Date("2026-12-19T12:00:00Z"))).toMatchObject({ enviados: 0 });
    expect(await enviarRecordatorios(new Date("2026-12-26T12:00:00Z"))).toMatchObject({ enviados: 1 });
    const err = await prisma.ocurrenciaEvento.findFirst({ where: { avisoError: { not: null } } });
    expect(err?.avisoError).toContain("buzón inexistente");
  });

  it("FB-302: mover un evento a otro día; los que se repiten no", async () => {
    const r = await guardarEvento({ fecha: "2026-11-30", titulo: "INTERNET", importe: "190000" }, null, actor);
    const rep = await guardarEvento({ fecha: "2026-11-10", titulo: "Alquiler", repetir: "MENSUAL" }, null, actor);
    if (!r.ok || !rep.ok) throw new Error();
    expect(await moverEvento(r.id, "2026-12-02", actor)).toEqual({ ok: true });
    expect((await prisma.eventoCalendario.findUniqueOrThrow({ where: { id: r.id } })).fecha.toISOString().slice(0, 10)).toBe("2026-12-02");
    expect(await moverEvento(r.id, "fecha", actor)).toMatchObject({ ok: false });
    expect(await moverEvento(rep.id, "2026-11-11", actor)).toMatchObject({ ok: false, error: expect.stringMatching(/Editar/) });
  });

  it("cuenta de mail: valida y conserva la contraseña si se deja vacía", async () => {
    await expect(guardarConfigMail({ host: "x", usuario: "a@x.com", clave: "z" })).rejects.toThrow(/Servidor/);
    await expect(guardarConfigMail({ host: "smtp.gmail.com", usuario: "a@x.com", clave: "" })).rejects.toThrow(/contraseña/);
    const a = await guardarConfigMail({ host: "smtp.gmail.com", usuario: "a@x.com", clave: "abcd efgh" });
    expect(a).toMatchObject({ clave: "abcdefgh", seguro: true, puerto: 465 });
    expect(await guardarConfigMail({ host: "smtp.gmail.com", puerto: "587", seguro: "starttls", usuario: "a@x.com", clave: "" })).toMatchObject({ clave: "abcdefgh", seguro: false, puerto: 587 });
  });
});
