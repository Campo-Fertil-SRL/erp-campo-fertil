import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { anularIngreso, guardarIngreso, sincronizarCosechas } from "@/lib/planta/servicio";
import { anularEgreso, guardarEgreso } from "@/lib/planta/egresos";
import { actualizar } from "@/lib/entidades/servicio";
import { confirmarImportacion } from "@/lib/importacion";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const c = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  c.soja = (await prisma.productoCarga.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } })).id;
  c.cf = (await prisma.cliente.create({ data: { razonSocial: "Campo Fértil", interno: true } })).id;
  c.campo = (await prisma.campo.create({ data: { nombre: "La Margarita" } })).id;
  c.lote = (await prisma.lote.create({ data: { campoId: c.campo, nombre: "L1", superficie: "100" } })).id;
  c.camp = (await prisma.campania.create({ data: { nombre: "2026/2027" } })).id;
  const s1 = await prisma.cultivo.upsert({ where: { nombre: "Soja 1ra" }, update: { productoCargaId: c.soja, activo: true }, create: { nombre: "Soja 1ra", productoCargaId: c.soja } });
  const s2 = await prisma.cultivo.upsert({ where: { nombre: "Soja 2da" }, update: { productoCargaId: c.soja, activo: true }, create: { nombre: "Soja 2da", productoCargaId: c.soja } });
  c.sie1 = (await prisma.siembra.create({ data: { nombre: "S1", campaniaId: c.camp, loteId: c.lote, cultivoId: s1.id, superficieSembrada: "100", fechaSiembra: new Date("2025-11-01") } })).id;
  c.sie2 = (await prisma.siembra.create({ data: { nombre: "S2", campaniaId: c.camp, loteId: c.lote, cultivoId: s2.id, superficieSembrada: "100", fechaSiembra: new Date("2026-02-05") } })).id;
});
const ing = (o: Record<string, string> = {}) => ({ fecha: "2026-11-10", productoId: String(c.soja), productorId: String(c.cf), operacion: "PROPIO", campoId: String(c.campo), loteId: String(c.lote), campaniaId: String(c.camp), kgSinMerma: "30000", mermaKg: "500", humedad: "14", humedadFinal: "13", tipoCambio: "1000", ...o });

describe("FB-201: la cosecha sale del ingreso a planta (cereal + campo + lote)", () => {
  it("el ingreso propio crea la cosecha de su siembra; editarlo la actualiza y anularlo la da de baja", async () => {
    const r = await guardarIngreso(ing(), null, actor);
    expect(r).toMatchObject({ ok: true, aviso: null });
    if (!r.ok) return;
    // Soja de primera y de segunda en el lote: va a la última sembrada hasta la fecha del ingreso
    let k = await prisma.cosecha.findUniqueOrThrow({ where: { ingresoPlantaId: r.id } });
    expect([k.siembraId, k.toneladas.toString(), k.humedad?.toString(), k.destino, k.activo]).toEqual([c.sie2, "29.5", "14", "Planta", true]); // FB-355: destino

    // En la cosecha se completa el precio; siembra, fecha y toneladas mandan desde el ingreso
    const def = obtenerEntidad("cosechas")!;
    expect(await actualizar(def, k.id, { siembraId: String(c.sie1), fecha: "2020-01-01", toneladas: "1", precioTn: "300000" }, actor)).toMatchObject({ ok: true });
    k = await prisma.cosecha.findUniqueOrThrow({ where: { id: k.id } });
    expect([k.siembraId, k.toneladas.toString(), k.fecha.toISOString().slice(0, 10), k.ingreso.toString()]).toEqual([c.sie2, "29.5", "2026-11-10", "8850000"]);
    await guardarIngreso(ing({ kgSinMerma: "40000", directo: "1" }), r.id, actor); // el directo también es cosecha
    k = await prisma.cosecha.findUniqueOrThrow({ where: { id: k.id } });
    expect([k.toneladas.toString(), k.ingreso.toString(), k.activo]).toEqual(["39.5", "11850000", true]);

    await anularIngreso(r.id, "error", actor);
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { id: k.id } })).activo).toBe(false);
    expect(await prisma.cosecha.count()).toBe(1);
  });

  it("sin campaña toma la siembra de ese cereal en el lote; sin siembra avisa; un tercero no genera; no hay alta a mano", async () => {
    const r0 = await guardarIngreso(ing({ campaniaId: "", fecha: "2026-01-10" }), null, actor);
    if (!r0.ok) throw new Error("no guardó");
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { ingresoPlantaId: r0.id } })).siembraId).toBe(c.sie1);
    await prisma.siembra.updateMany({ data: { activo: false } });
    expect(await guardarIngreso(ing(), null, actor)).toMatchObject({ ok: true, aviso: expect.stringContaining("No hay una siembra de soja") });
    const wag = await prisma.cliente.create({ data: { razonSocial: "Wagner" } });
    await guardarIngreso(ing({ productorId: String(wag.id), operacion: "ACOPIO" }), null, actor);
    expect(await prisma.cosecha.count()).toBe(1);
    expect(obtenerEntidad("cosechas")!.sinAlta).toBe(true); // sin «+ Nueva cosecha» ni importación
    await expect(confirmarImportacion(obtenerEntidad("cosechas")!, [], actor)).rejects.toThrow("se generan solas");
  });

  it("FB-203: cultivo con el nombre del cereal sin vincular, sin lote (un solo lote en el campo), otra campaña; «traer» las que faltan", async () => {
    const colza = (await prisma.productoCarga.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } })).id;
    const cul = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: { productoCargaId: null, activo: true }, create: { nombre: "Colza" } });
    const otra = await prisma.campania.create({ data: { nombre: "2025/2026" } });
    const sie = await prisma.siembra.create({ data: { nombre: "C", campaniaId: otra.id, loteId: c.lote, cultivoId: cul.id, superficieSembrada: "50", fechaSiembra: new Date("2026-05-01") } });
    const r = await guardarIngreso(ing({ productoId: String(colza), loteId: "" }), null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.aviso).toBeNull();
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { ingresoPlantaId: r.id } })).siembraId).toBe(sie.id);

    // Una cargada antes (sin cosecha) se trae con el botón; la que no tiene siembra se informa
    await prisma.cosecha.deleteMany();
    const sinSiembra = await guardarIngreso(ing({ productoId: String((await prisma.productoCarga.upsert({ where: { nombre: "Maíz" }, update: {}, create: { nombre: "Maíz" } })).id) }), null, actor);
    const t = await sincronizarCosechas();
    expect(t.con).toBe(1);
    expect(t.faltan).toEqual([expect.stringContaining(sinSiembra.ok ? `I-${String(sinSiembra.numero).padStart(5, "0")}: No hay una siembra de maíz` : "x")]);
  });
});

describe("FB-355: la cosecha también sale del egreso directo (del campo al cliente)", () => {
  const egr = (o: Record<string, string> = {}) => ({ fecha: "2026-11-12", productoId: String(c.soja), titularId: String(c.cf), kgNetos: "28000", kgDescargados: "27500", humedad: "13", directo: "1", campoId: String(c.campo), loteId: String(c.lote), campaniaId: String(c.camp), silos: {}, ...o });
  it("egreso directo propio con lote → cosecha con el comprador; sin duplicar con el ingreso directo del mismo CTG; anular la da de baja", async () => {
    const comp = await prisma.cliente.create({ data: { razonSocial: "Cargill" } });
    const r = await guardarEgreso(egr({ compradorId: String(comp.id), ctg: "10100" }) as never, null, actor);
    if (!r.ok) throw new Error(JSON.stringify(r));
    let k = await prisma.cosecha.findUniqueOrThrow({ where: { egresoPlantaId: r.id } });
    expect([k.siembraId, k.toneladas.toString(), k.destino, k.activo]).toEqual([c.sie2, "27.5", "Cargill", true]);
    // La misma entrega cargada también como ingreso directo (mismo CTG): queda una sola cosecha (la del ingreso, con el comprador)
    const i = await guardarIngreso(ing({ directo: "1", ctg: "10100" }), null, actor);
    if (!i.ok) throw new Error("no guardó el ingreso");
    expect(await prisma.cosecha.count({ where: { activo: true } })).toBe(1);
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { ingresoPlantaId: i.id } })).destino).toBe("Cargill");
    // Volver a guardar el egreso no la duplica
    await guardarEgreso(egr({ compradorId: String(comp.id), ctg: "10100" }) as never, r.id, actor);
    expect(await prisma.cosecha.count({ where: { activo: true } })).toBe(1);
    // Sin el ingreso, la cosecha vuelve a ser la del egreso; anular el egreso la da de baja
    await anularIngreso(i.id, "x", actor);
    await guardarEgreso(egr({ compradorId: String(comp.id), ctg: "10100" }) as never, r.id, actor);
    k = await prisma.cosecha.findUniqueOrThrow({ where: { egresoPlantaId: r.id } });
    expect(k.activo).toBe(true);
    await anularEgreso(r.id, "error", actor);
    expect((await prisma.cosecha.findUniqueOrThrow({ where: { id: k.id } })).activo).toBe(false);
  });
  it("de un tercero, no directo o sin lote no genera; lote de otro campo da error", async () => {
    const wag = await prisma.cliente.create({ data: { razonSocial: "Wagner" } });
    await guardarEgreso(egr({ titularId: String(wag.id) }) as never, null, actor);
    await guardarEgreso(egr({ campoId: "", loteId: "" }) as never, null, actor);
    expect(await prisma.cosecha.count()).toBe(0);
    const otro = await prisma.campo.create({ data: { nombre: "Otro" } });
    expect(await guardarEgreso(egr({ campoId: String(otro.id) }) as never, null, actor)).toMatchObject({ ok: false, errores: { loteId: expect.any(String) } });
  });
});
