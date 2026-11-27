// FB-239: parte diario de hacienda del encargado de campo y aviso si un día no lo mandó.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ayerAr, cambiosParte, camposDelEncargado, camposGanaderosEn, camposSinParte, guardarParte, historialPartes, hoyAr, textoDetalle } from "@/lib/agro/partesHacienda";
import { obtenerAlertas } from "@/lib/alertas";
import { permisosInicialesDeRol } from "@/lib/permisos-catalogo";
import { limpiar, adminId } from "./helpers";
import { crearUsuario } from "@/lib/usuarios";
import { iniciarSesion } from "@/lib/auth-core";

// 20/11/2026 a las 10 de la mañana en Argentina (13 h UTC); a las 23 h de Argentina ya es 21/11 en UTC
const AHORA = new Date("2026-11-20T13:00:00Z");
let enc = 0, otro = 0, campo = 0;
beforeEach(async () => {
  await limpiar();
  const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ENCARGADO_CAMPO" } });
  enc = (await prisma.usuario.create({ data: { nombre: "Ramón", email: "ramon@x.local", passwordHash: "x", rolId: rol.id } })).id;
  otro = (await prisma.usuario.create({ data: { nombre: "Otro", email: "otro@x.local", passwordHash: "x", rolId: rol.id } })).id;
  campo = (await prisma.campo.create({ data: { nombre: "La Esperanza", encargadoId: enc, creadoEn: new Date("2026-01-01") } })).id;
  const lote = await prisma.lote.create({ data: { campoId: campo, nombre: "Potrero 1" } });
  await prisma.usoGanadero.create({ data: { loteId: lote.id, hectareas: "50", desde: new Date("2026-01-01") } });
});

describe("FB-239: parte diario de hacienda", () => {
  it("el día es el de Argentina", () => {
    expect(hoyAr(AHORA)).toBe("2026-11-20");
    expect(hoyAr(new Date("2026-11-21T02:00:00Z"))).toBe("2026-11-20"); // 23 h del 20 en Argentina
    expect(ayerAr(AHORA)).toBe("2026-11-19");
  });

  it("solo el encargado de ese campo, hoy o ayer; si lo vuelve a mandar se corrige (uno por día)", async () => {
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-20", nacidos: "3", categorias: { "muertos__VACA": "1" } }, enc, AHORA)).toEqual({ ok: true });
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-20", nacidos: "4", observaciones: "Se cortó el alambre" }, enc, AHORA)).toEqual({ ok: true });
    const p = await prisma.parteHacienda.findMany();
    expect(p.map((x) => [x.nacidos, x.muertos, x.enfermos, x.faltantes, x.observaciones])).toEqual([[4, 0, 0, 0, "Se cortó el alambre"]]);
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-19" }, enc, AHORA)).toEqual({ ok: true }); // ayer: todo bien
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-17" }, enc, AHORA)).toMatchObject({ ok: false });
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-20" }, otro, AHORA)).toMatchObject({ ok: false, error: expect.stringMatching(/a tu cargo/) });
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-20", categorias: { "muertos__TORO": "-2" } }, enc, AHORA)).toMatchObject({ ok: false });
    expect(await prisma.auditoria.count({ where: { modulo: "partes_hacienda" } })).toBe(3);
  });

  it("avisa los campos con encargado que no mandaron el parte de un día", async () => {
    await prisma.campo.create({ data: { nombre: "Sin encargado" } });
    expect((await camposSinParte("2026-11-19")).map((c) => c.nombre)).toEqual(["La Esperanza"]);
    await guardarParte({ campoId: campo, fecha: "2026-11-19" }, enc, AHORA);
    expect(await camposSinParte("2026-11-19")).toEqual([]);
    // En Alertas, con el permiso de ver los partes (con la fecha real de hoy)
    await prisma.parteHacienda.deleteMany();
    const alertas = await obtenerAlertas({ permisos: ["partes_hacienda.ver"] });
    expect(alertas.filter((a) => a.categoria === "HACIENDA").map((a) => a.texto)).toEqual([expect.stringMatching(/La Esperanza: Ramón no mandó el parte de hacienda de ayer/)]);
  });

  it("el rol Encargado de campo solo manda el parte; Administración ve los partes pero no manda", () => {
    expect(permisosInicialesDeRol("ENCARGADO_CAMPO")).toEqual(["partes_hacienda.crear"]);
    const adm = permisosInicialesDeRol("ADMINISTRACION");
    expect([adm.includes("partes_hacienda.ver"), adm.includes("partes_hacienda.crear")]).toEqual([true, false]);
  });

  it("FB-240: muertos, enfermos, faltantes y vacunados por categoría; el total es la suma", async () => {
    const r = await guardarParte({ campoId: campo, fecha: "2026-11-20", categorias: { "muertos__VACA": "2", "muertos__TERNERO": "1", "vacunados__TORITO TEJ": "15", "vacunados__VAQUILLITA": "30", "enfermos__NOVILLITO": "0" } }, enc, AHORA);
    expect(r).toEqual({ ok: true });
    const p = await prisma.parteHacienda.findFirstOrThrow();
    expect([p.muertos, p.enfermos, p.faltantes, p.vacunados]).toEqual([3, 0, 0, 45]);
    expect(p.detalle).toEqual({ muertos: { VACA: 2, TERNERO: 1 }, vacunados: { "TORITO TEJ": 15, VAQUILLITA: 30 } });
    expect([textoDetalle(p.detalle, "muertos"), textoDetalle(p.detalle, "vacunados"), textoDetalle(p.detalle, "faltantes")]).toEqual(["2 vaca · 1 ternero", "30 vaquillita · 15 torito tej", ""]);
  });

  it("FB-298: movidos entre campos por categoría (solo informa; no cambia el stock) y se ve al corregir", async () => {
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-20", categorias: { "movidos__VACA": "12", "movidos__TORO": "1" } }, enc, AHORA)).toEqual({ ok: true });
    const p = await prisma.parteHacienda.findFirstOrThrow();
    expect([p.movidos, textoDetalle(p.detalle, "movidos")]).toEqual([13, "12 vaca · 1 toro"]);
    expect(await prisma.movimientoHacienda.count()).toBe(0);
    expect(cambiosParte({ movidos: 13, detalle: { movidos: { VACA: 12, TORO: 1 } } }, { movidos: 10, detalle: { movidos: { VACA: 10 } } })).toEqual(["Movidos entre campos · vaca: 12 → 10", "Movidos entre campos · toro: 1 → 0"]);
  });

  it("FB-241: el encargado sin mail entra con un nombre de usuario", async () => {
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ENCARGADO_CAMPO" } });
    const admin = await adminId();
    expect(await crearUsuario({ nombre: "Juan Pérez", email: " Juan.Perez ", rolId: rol.id, password: "campo2026" }, admin)).toMatchObject({ ok: true });
    expect(await crearUsuario({ nombre: "Doc", email: "30111222", rolId: rol.id, password: "campo2026" }, admin)).toMatchObject({ ok: true }); // con su DNI
    expect(await crearUsuario({ nombre: "Mal", email: "juan pérez", rolId: rol.id, password: "campo2026" }, admin)).toMatchObject({ ok: false, errores: { email: expect.any(String) } });
    expect(await crearUsuario({ nombre: "Corto", email: "jp", rolId: rol.id, password: "campo2026" }, admin)).toMatchObject({ ok: false });
    expect(await crearUsuario({ nombre: "Repetido", email: "juan.perez", rolId: rol.id, password: "campo2026" }, admin)).toMatchObject({ ok: false, errores: { email: expect.stringMatching(/Ya existe/) } });
    const r = await iniciarSesion("JUAN.PEREZ", "campo2026", { ip: "10.9.9.9", userAgent: "test" });
    expect(r.ok).toBe(true);
  });

  it("FB-242: solo los campos con ganado aparecen (parte, informe y alertas)", async () => {
    const agricola = (await prisma.campo.create({ data: { nombre: "El Trigal", creadoEn: new Date("2026-01-01") } })).id; // sin ganado ni encargado
    const termino = (await prisma.campo.create({ data: { nombre: "Ya sin ganado", creadoEn: new Date("2026-01-01") } })).id;
    const l = await prisma.lote.create({ data: { campoId: termino, nombre: "1" } });
    await prisma.usoGanadero.create({ data: { loteId: l.id, hectareas: "10", desde: new Date("2026-01-01"), hasta: new Date("2026-10-31") } });
    expect((await camposDelEncargado(enc, AHORA)).map((c) => c.nombre)).toEqual(["La Esperanza"]);
    await prisma.campo.update({ where: { id: agricola }, data: { encargadoId: otro } }); // ajeno: no lo puede cargar
    expect(await guardarParte({ campoId: agricola, fecha: "2026-11-20" }, enc, AHORA)).toMatchObject({ ok: false });
    await prisma.campo.update({ where: { id: agricola }, data: { encargadoId: null } });
    expect((await camposSinParte("2026-11-19")).map((c) => c.nombre)).toEqual(["La Esperanza"]);
    // En el informe de octubre todavía aparece el que tuvo ganado hasta el 31/10
    expect((await camposGanaderosEn("2026-10-01", "2026-10-31")).map((c) => c.nombre)).toEqual(["La Esperanza", "Ya sin ganado"]);
    expect((await camposGanaderosEn("2026-11-01", "2026-11-20")).map((c) => c.nombre)).toEqual(["La Esperanza"]);
  });

  it("FB-246: si corrigen el parte, queda qué se cambió, quién y cuándo", async () => {
    await guardarParte({ campoId: campo, fecha: "2026-11-20", nacidos: "2", categorias: { "muertos__VACA": "1" }, observaciones: "Todo ok" }, enc, AHORA);
    await guardarParte({ campoId: campo, fecha: "2026-11-20", nacidos: "2", categorias: { "muertos__VACA": "2", "vacunados__TERNERO": "10" }, observaciones: "Todo ok" }, enc, AHORA);
    await guardarParte({ campoId: campo, fecha: "2026-11-20", nacidos: "3", categorias: { "muertos__VACA": "2", "vacunados__TERNERO": "10" } }, enc, AHORA);
    const p = await prisma.parteHacienda.findFirstOrThrow();
    const h = (await historialPartes([p.id])).get(p.id)!;
    expect(h.map((x) => [x.usuario, x.cambios])).toEqual([
      ["Ramón", ["Murieron · vaca: 1 → 2", "Vacunados · ternero: 0 → 10"]],
      ["Ramón", ["Nacieron: 2 → 3", "Otra cosa: “Todo ok” → “—”"]],
    ]);
    // Parte viejo sin detalle por categoría: se compara el total
    expect(cambiosParte({ muertos: 1 }, { muertos: 3, detalle: { muertos: { VACA: 3 } } })).toEqual(["Murieron: 1 → 3"]);
  });

  it("FB-245: con encargado asignado le aparece aunque el campo no tenga ganado cargado", async () => {
    const sinGanado = (await prisma.campo.create({ data: { nombre: "Don Pedro", encargadoId: enc, creadoEn: new Date("2026-01-01") } })).id;
    expect((await camposDelEncargado(enc, AHORA)).map((c) => c.nombre)).toEqual(["Don Pedro", "La Esperanza"]);
    expect(await guardarParte({ campoId: sinGanado, fecha: "2026-11-20", nacidos: "1" }, enc, AHORA)).toEqual({ ok: true });
    expect((await camposGanaderosEn("2026-11-01", "2026-11-20")).map((c) => c.nombre)).toEqual(["Don Pedro", "La Esperanza"]);
  });
});

describe("FB-292: encargado general (permiso de todos los campos)", () => {
  it("con el permiso ve y carga todos los campos ganaderos (los suyos primero); sin él, solo los suyos", async () => {
    const encId = (await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" } })).encargadoId!;
    const general = (await prisma.usuario.create({ data: { nombre: "ENCARGADOCAMPO", email: "encargadocampo@x.com", passwordHash: "x", rolId: (await prisma.rol.findUniqueOrThrow({ where: { codigo: "ENCARGADO_CAMPO" } })).id } })).id;
    const propio = (await prisma.campo.create({ data: { nombre: "Zeta", encargadoId: general, creadoEn: new Date("2026-01-01") } })).id;
    const ajeno = (await prisma.campo.findFirstOrThrow({ where: { nombre: "La Esperanza" } })).id;
    // Sin el permiso: solo el suyo
    expect((await camposDelEncargado(general, AHORA)).map((c) => c.nombre)).toEqual(["Zeta"]);
    expect(await guardarParte({ campoId: ajeno, fecha: "2026-11-20" }, general, AHORA)).toMatchObject({ ok: false, error: expect.stringMatching(/a tu cargo/) });
    // Con el permiso: todos, el suyo primero, y puede mandar el de cualquiera
    expect((await camposDelEncargado(general, AHORA, true)).map((c) => c.nombre)).toEqual(["Zeta", "La Esperanza"]);
    expect(await guardarParte({ campoId: ajeno, fecha: "2026-11-20", nacidos: "2" }, general, AHORA, true)).toEqual({ ok: true });
    expect(await guardarParte({ campoId: propio, fecha: "2026-11-20" }, general, AHORA, true)).toEqual({ ok: true });
    // El encargado del campo sigue viendo solo el suyo
    expect((await camposDelEncargado(encId, AHORA)).map((c) => c.nombre)).toEqual(["La Esperanza"]);
    // El permiso existe en el catálogo y no lo tiene ningún rol de entrada (salvo el administrador)
    const { permisosInicialesDeRol } = await import("@/lib/permisos-catalogo");
    for (const r of ["ENCARGADO_CAMPO", "ADMINISTRACION", "CAMPO", "LOGISTICA"]) expect(permisosInicialesDeRol(r)).not.toContain("partes_hacienda_todos.crear");
    expect(permisosInicialesDeRol("ADMINISTRADOR")).toContain("partes_hacienda_todos.crear");
  });
});
