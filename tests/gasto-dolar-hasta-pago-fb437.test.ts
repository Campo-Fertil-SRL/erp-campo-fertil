// FB-437: gasto agrícola en dólares con fecha de pago: el dólar se actualiza solo hasta ese día y ahí queda fijo.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { actualizarCotizacionGastos, crearGasto } from "@/lib/agro/gastos";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });
const dolar = (fecha: string, valor: string) => prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: new Date(`${fecha}T00:00:00Z`), valor, fuente: "MANUAL" } });

describe("FB-437: dólar actualizado hasta la fecha de pago", () => {
  it("toma el último dólar hasta hoy, lo actualiza cada día y el día de pago queda fijo", async () => {
    const u = await adminId();
    const colza = await prisma.cultivo.upsert({ where: { nombre: "Colza" }, update: {}, create: { nombre: "Colza" } });
    const camp = await prisma.campania.create({ data: { nombre: "Colza 2026/2027", ciclo: "2026/2027", cultivoId: colza.id } });
    const a = await prisma.campo.create({ data: { nombre: "Neumann" } });
    for (const [n, ha] of [["1", "70"], ["2", "30"]]) {
      const l = await prisma.lote.create({ data: { campoId: a.id, nombre: n, superficie: ha } });
      await prisma.siembra.create({ data: { nombre: `s${n}`, campaniaId: camp.id, loteId: l.id, cultivoId: colza.id, superficieSembrada: ha } });
    }
    const cat = await prisma.categoriaGasto.upsert({ where: { nombre: "Seguros FB-437" }, update: {}, create: { nombre: "Seguros FB-437" } });
    const hoy = new Date().toISOString().slice(0, 10);
    const ayer = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const pago = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
    const base = { fecha: ayer, ciclo: "2026/2027", categoriaId: String(cat.id), descripcion: "Nación Seguros, N° 84556", clase: "INDIRECTO", metodo: "HECTAREAS", importe: "9.729,22", moneda: "USD" };
    await dolar(ayer, "1450");
    // La fecha de pago no puede ser anterior al gasto
    expect(await crearGasto({ ...base, cotizacionHasta: "2020-01-01" }, u)).toMatchObject({ ok: false, error: /anterior/ });
    // Con fecha de pago, la cotización escrita no se usa: va el último dólar hasta hoy (1.450)
    const r = await crearGasto({ ...base, cotizacion: "1.000", cotizacionHasta: pago }, u);
    if (!r.ok) throw new Error(r.error);
    const leer = () => prisma.gastoAgricola.findUniqueOrThrow({ where: { id: r.id }, include: { distribucion: { orderBy: { importe: "desc" } } } });
    let g = await leer();
    expect([String(g.cotizacion), String(g.importe), g.cotizacionHasta?.toISOString().slice(0, 10)]).toEqual(["1450", "14107369", pago]);
    expect(g.distribucion.map((d) => String(d.importe))).toEqual(["9875158.3", "4232210.7"]);
    // Sale el dólar de hoy: se actualiza el importe y el reparto (70 / 30)
    await dolar(hoy, "1480");
    expect(await actualizarCotizacionGastos()).toBe(1);
    g = await leer();
    expect([String(g.cotizacion), String(g.importe), String(g.importeOriginal)]).toEqual(["1480", "14399245.6", "9729.22"]);
    expect(g.distribucion.map((d) => String(d.importe))).toEqual(["10079471.92", "4319773.68"]);
    expect(await actualizarCotizacionGastos()).toBe(0); // sin dólar nuevo, nada
    // Pasado el día de pago queda el de ese día, aunque después haya otros
    const despues = (dias: number) => new Date(new Date(`${pago}T00:00:00Z`).getTime() + dias * 86400000);
    await dolar(pago, "1500"); await dolar(despues(1).toISOString().slice(0, 10), "1600");
    expect(await actualizarCotizacionGastos(despues(3))).toBe(1);
    expect(String((await leer()).cotizacion)).toBe("1500");
    // Mucho después ya no se revisa
    await prisma.cotizacion.updateMany({ where: { tipo: "DOLAR_DIVISA", fecha: new Date(`${pago}T00:00:00Z`) }, data: { valor: "1700" } });
    expect(await actualizarCotizacionGastos(despues(30))).toBe(0);
  });
});
