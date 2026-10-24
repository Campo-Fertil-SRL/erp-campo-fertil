import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { netoViaje } from "@/lib/viajes/calculos";
import { guardarViaje } from "@/lib/viajes/servicio";
import { prepararImportacionViajes } from "@/lib/viajes/importar";
import { costosCampania, granoDeCultivo } from "@/lib/agro/arrendamiento";
import { limpiar, adminId } from "./helpers";

const f = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: { toString(): string } | null | undefined) => x?.toString() ?? null;

describe("FB-085: neto de la mercadería propia", () => {
  it("se carga el % de merma o las toneladas netas y el otro se calcula sobre lo descargado", () => {
    expect([netoViaje({ toneladas: "31", toneladasDestino: "30", mermaPorcentaje: "5" })].map((n) => [s(n.netas), s(n.merma)])).toEqual([["28.5", "5"]]);
    expect([netoViaje({ toneladas: "30", toneladasNetas: "28.5" })].map((n) => [s(n.netas), s(n.merma)])).toEqual([["28.5", "5"]]);
    // Si vienen los dos, mandan las toneladas netas
    expect(s(netoViaje({ toneladasDestino: "30", mermaPorcentaje: "10", toneladasNetas: "29.4" }).merma)).toBe("2");
    expect(netoViaje({ toneladasDestino: "30", toneladasNetas: "31" }).error?.campo).toBe("toneladasNetas");
    expect(netoViaje({ toneladasDestino: "30", mermaPorcentaje: "100" }).error?.campo).toBe("mermaPorcentaje");
    expect(netoViaje({ toneladasDestino: "30" })).toEqual({ netas: null, merma: null });
    expect(["Soja", "Maíz", "maiz", "Trigo", "Avena"].map(granoDeCultivo)).toEqual(["SOJA", "MAIZ", "MAIZ", "TRIGO", null]);
  });
});

describe("FB-085: ingreso del lote por viajes de mercadería propia", () => {
  let actor = 0;
  const ctx = {} as Record<string, number>;
  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    await prisma.parametro.upsert({ where: { clave: "cotizaciones.ultima_actualizacion" }, create: { clave: "cotizaciones.ultima_actualizacion", nombre: "x", valor: `${new Date().toISOString()} | Dólar: OK | Pizarra: OK` }, update: { valor: `${new Date().toISOString()} | Dólar: OK | Pizarra: OK` } });
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const campo = await prisma.campo.create({ data: { nombre: "La Esperanza", superficieTotal: "100", tenencia: "PROPIO", arrendamientoForma: "MONTO_HA", arrendamientoMoneda: "ARS", arrendamientoValorHa: "1000" } });
    const lote = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "100" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    await prisma.siembra.create({ data: { nombre: "s", campaniaId: camp.id, loteId: lote.id, cultivoId: soja.id, superficieSembrada: "100", estado: "SEMBRADA" } });
    Object.assign(ctx, { campo: campo.id, lote: lote.id, producto: soja.productoCargaId! });
    ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "Acopio SA" } })).id;
    ctx.o = (await prisma.lugar.create({ data: { nombre: "Campo" } })).id;
    ctx.dst = (await prisma.lugar.create({ data: { nombre: "Planta" } })).id;
    ctx.ch = (await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222" } })).id;
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR", fecha: f("2026-10-09"), valor: "1400", fuente: "MANUAL" },
      { tipo: "SOJA", fecha: f("2026-10-09"), valor: "320000", fuente: "MANUAL" },
      { tipo: "SOJA", fecha: f("2026-10-13"), valor: "330000", fuente: "MANUAL" },
    ] });
  });

  const viaje = (fecha: string, extra: Record<string, string>) => guardarViaje({
    fecha, clienteId: String(ctx.cli), origenId: String(ctx.o), destinoId: String(ctx.dst), productoId: String(ctx.producto), choferId: String(ctx.ch),
    toneladas: "31", toneladasDestino: "30", mercaderiaPropia: "1", loteId: String(ctx.lote), ...extra,
  }, null, actor);

  it("guarda el neto del viaje y el ingreso del lote es neto × pizarra del día del viaje", async () => {
    // Domingo 11/10 → pizarra del viernes 09/10; martes 13/10 → la de ese día
    const r1 = await viaje("2026-10-11", { mermaPorcentaje: "5" });
    const r2 = await viaje("2026-10-13", { toneladasNetas: "29,4" });
    expect([r1.ok, r2.ok]).toEqual([true, true]);
    const v1 = await prisma.viaje.findUniqueOrThrow({ where: { id: (r1 as { id: number }).id } });
    expect([s(v1.toneladasNetas), s(v1.mermaPorcentaje), v1.campoId]).toEqual(["28.5", "5", ctx.campo]);
    const c = await costosCampania("2026/2027", { hoy: f("2026-10-17") });
    const u = c.campos[0].usos[0];
    // 28,5 t × $320.000 + 29,4 t × $330.000
    expect(s(u.ingreso.ars)).toBe(String(28.5 * 320000 + 29.4 * 330000));
    expect([u.porViajes?.viajes, s(u.porViajes?.toneladas), u.porViajes?.sinPrecio, u.cosechado]).toEqual([2, "57.9", 0, true]);
    // Un viaje que no es mercadería propia no guarda el neto
    const r3 = await guardarViaje({ fecha: "2026-10-13", clienteId: String(ctx.cli), origenId: String(ctx.o), destinoId: String(ctx.dst), toneladas: "30", mermaPorcentaje: "5" }, null, actor);
    expect(r3.ok && s((await prisma.viaje.findUniqueOrThrow({ where: { id: r3.id } })).toneladasNetas)).toBe(null);
  });

  it("importación de viajes con campo, lote, merma y kilos netos", async () => {
    const p = await prepararImportacionViajes(leerCsv([
      "Fecha;Cliente;Chofer;Kilos;Tarifa;Campo;Lote;Merma %;Kilos netos",
      "13/10/2026;Acopio SA;Pérez;30000;10000;La Esperanza;1;4;",
      "13/10/2026;Acopio SA;Pérez;30000;10000;La Esperanza;1;;28.800",
      "13/10/2026;Acopio SA;Pérez;30000;10000;No Existe;;;",
      "13/10/2026;Acopio SA;Pérez;30000;10000;;;5;",
    ].join("\n")));
    expect(p.columnas.map((c) => c.uso)).toEqual(["Fecha", "Cliente", "Chofer", "Kilos", "Tarifa ($ por tonelada)", "Campo (mercadería propia)", "Lote", "Merma %", "Kilos netos"]);
    expect([p.filas[0].toneladasNetas, p.filas[0].mermaPorcentaje, p.filas[1].toneladasNetas, p.filas[1].mermaPorcentaje]).toEqual(["28.8", "4", "28.8", "4"]);
    expect(p.filas[2].errores.join()).toMatch(/no existe el campo/);
    expect(p.filas[3].errores.join()).toMatch(/indicá el campo/);
  });
});
