// FB-162: campos y lotes importados por separado; elegir a qué campo corresponde cada lote; pasar lotes de campo.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { confirmarImportacionCamposNuevos, prepararImportacionCamposNuevos } from "@/lib/agro/importarCamposLotes";
import { confirmarImportacionLotesSueltos, moverLotes, prepararImportacionLotesSueltos, proponerCampo } from "@/lib/agro/lotesCampos";
import { adminId, limpiar } from "./helpers";

describe("FB-162: campos y lotes por separado", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("campos: solo el nombre es obligatorio; lo que falta queda «a revisar» y no borra lo cargado", async () => {
    const p = await prepararImportacionCamposNuevos(leerCsv(["Campo;Hectáreas totales;Tenencia", "La Esperanza;;", "San Jorge;300;Alquilado", "Malo;x;Otro"].join("\n")));
    expect(p.filas.map((f) => [f.campo, f.errores.length > 0])).toEqual([["La Esperanza", false], ["San Jorge", false], ["Malo", true]]);
    expect(p.filas[0].avisos.join()).toMatch(/faltan hectáreas totales, tenencia.*forma del arrendamiento, valor por ha/);
    const r = await confirmarImportacionCamposNuevos(p.filas.filter((f) => !f.errores.length), actor);
    expect(r.ok && r.r).toMatchObject({ creados: 2 });
    const esp = await prisma.campo.findUniqueOrThrow({ where: { nombre: "La Esperanza" } });
    expect([esp.revisar, esp.tenencia, esp.superficieTotal]).toEqual([true, "PROPIO", null]);
    // Reimportar con celdas vacías no borra lo que ya tenía
    const r2 = await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos(leerCsv("Campo;Ubicación\nSan Jorge;Marcos Juárez"))).filas, actor);
    expect(r2.ok).toBe(true);
    const sj = await prisma.campo.findUniqueOrThrow({ where: { nombre: "San Jorge" } });
    expect([sj.superficieTotal?.toString(), sj.tenencia, sj.ubicacion]).toEqual(["300", "ALQUILADO", "Marcos Juárez"]);
  });

  it("lotes sin campaña: se propone el campo por nombre, se elige el que falta y reimportar no duplica", async () => {
    const esp = await prisma.campo.create({ data: { nombre: "La Esperanza" } });
    const sj = await prisma.campo.create({ data: { nombre: "San Jorge" } });
    expect([proponerCampo("la esperanza", [esp, sj]), proponerCampo("Esperanza", [esp, sj]), proponerCampo("Don Pedro", [esp, sj]), proponerCampo("", [esp, sj])]).toEqual([esp.id, esp.id, null, null]);
    const csv = ["Lote;Campo;Hectáreas;Hectáreas productivas;Observaciones", "1 (borrar esta fila);X;1;;", "1;LA ESPERANZA;120;110;", "2;Esperanza;80;;", "Bajo;Don Pedro;50;;", "Loma;;;;sin datos", "1;La Esperanza;10;;repetido"].join("\n");
    const p = await prepararImportacionLotesSueltos(leerCsv(csv));
    expect(p.filas.map((f) => [f.lote, f.campoId])).toEqual([["1", esp.id], ["2", esp.id], ["BAJO", null], ["LOMA", null], ["1", esp.id]]);
    expect(p.equivalencias.map((e) => [e.texto, e.campoId, e.lotes])).toEqual([["LA ESPERANZA", esp.id, 2], ["Esperanza", esp.id, 1], ["Don Pedro", null, 1], ["", null, 1]]);
    expect(p.filas[2].errores).toEqual(["elegí a qué campo corresponde"]);
    expect(p.filas[4].errores.join()).toMatch(/repetido.*fila 3/);
    // «Don Pedro» de la planilla es San Jorge; el lote sin campo también
    const elegidas = p.filas.slice(0, 4).map((f) => ({ ...f, campoId: f.campoId ?? sj.id }));
    const r = await confirmarImportacionLotesSueltos(elegidas, actor);
    expect(r.ok && r.r).toEqual({ creados: 4, actualizados: 0 });
    const lotes = await prisma.lote.findMany({ orderBy: { id: "asc" }, include: { campo: true } });
    expect(lotes.map((l) => [l.nombre, l.campo.nombre, l.superficie?.toString() ?? null, l.revisar])).toEqual([["1", "La Esperanza", "120", false], ["2", "La Esperanza", "80", false], ["BAJO", "San Jorge", "50", false], ["LOMA", "San Jorge", null, true]]);
    expect(lotes[2].observaciones).toBe("En la planilla: campo «Don Pedro»");
    // Reimportar: completa lo que falta, no duplica ni pisa
    const r2 = await confirmarImportacionLotesSueltos([{ ...elegidas[3], hectareas: "40" }, { ...elegidas[0], hectareas: "999" }], actor);
    expect(r2.ok && r2.r).toEqual({ creados: 0, actualizados: 1 });
    expect((await prisma.lote.findMany({ orderBy: { id: "asc" } })).map((l) => l.superficie?.toString())).toEqual(["120", "80", "50", "40"]);
    // El servidor no confía en lo que manda la pantalla: sin campo, no guarda nada
    const r3 = await confirmarImportacionLotesSueltos([{ ...elegidas[0], lote: "NUEVO", campoId: null }], actor);
    expect(r3.ok).toBe(false);
    // Datos alterados a mano: números inválidos, tipos raros y textos gigantes no pasan o se recortan
    const r4 = await confirmarImportacionLotesSueltos([{ ...elegidas[0], lote: "X", hectareas: "abc" }, { ...elegidas[0], lote: "Y", productivas: "1e400", campoId: "1; drop table lotes" as never }], actor);
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.errores.join()).toMatch(/hectáreas inválidas.*\n?.*(elegí a qué campo|productivas inválidas)/s);
    const r5 = await confirmarImportacionLotesSueltos([{ ...elegidas[0], lote: "Z".repeat(5000), observaciones: "<script>x</script>".repeat(100) }], actor);
    expect(r5.ok).toBe(true);
    const z = await prisma.lote.findFirstOrThrow({ where: { nombre: { startsWith: "ZZZ" } } });
    expect([z.nombre.length, z.observaciones!.length]).toEqual([60, 500]);
  });

  it("pasar lotes a otro campo: lo siguen sus viajes y siembras; no deja dos lotes con el mismo nombre", async () => {
    const a = await prisma.campo.create({ data: { nombre: "Campo A" } });
    const b = await prisma.campo.create({ data: { nombre: "Campo B" } });
    const l1 = await prisma.lote.create({ data: { campoId: a.id, nombre: "1" } });
    const l2 = await prisma.lote.create({ data: { campoId: a.id, nombre: "2" } });
    await prisma.lote.create({ data: { campoId: b.id, nombre: "2" } });
    const cultivo = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: cultivo.id } });
    await prisma.siembra.create({ data: { nombre: "Soja 2026/2027 · Campo A · 1 · Soja", campaniaId: camp.id, loteId: l1.id, cultivoId: cultivo.id, superficieSembrada: "10" } });
    const cli = await prisma.cliente.create({ data: { razonSocial: "Acopio" } });
    const o = await prisma.lugar.create({ data: { nombre: "Origen" } }), d = await prisma.lugar.create({ data: { nombre: "Destino" } });
    const v = await prisma.viaje.create({ data: { fecha: new Date("2026-10-01T00:00:00Z"), clienteId: cli.id, origenId: o.id, destinoId: d.id, campoId: a.id, loteId: l1.id, mercaderiaPropia: true } });

    expect(await moverLotes([l1.id, l2.id], b.id, actor)).toMatchObject({ ok: false, mensaje: expect.stringContaining("ya tiene un lote «2»") });
    expect((await prisma.lote.findUniqueOrThrow({ where: { id: l1.id } })).campoId).toBe(a.id); // nada a medias
    expect(await moverLotes([l1.id], b.id, actor)).toEqual({ ok: true, movidos: 1 });
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v.id } })).campoId).toBe(b.id);
    expect((await prisma.siembra.findFirstOrThrow({ where: { loteId: l1.id } })).nombre).toBe("Soja 2026/2027 · Campo B · 1 · Soja");
    expect(await prisma.auditoria.count({ where: { operacion: "MOVER_LOTE" } })).toBe(1);
  });
});
