// FB-276: rendimientos en dólares (cada movimiento con el dólar de su fecha; lo cargado en US$ con su importe).
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cargarTabla } from "@/lib/cotizaciones";
import { resultadoDeSiembra, resultadoEnDolares } from "@/lib/agro/resultados";
import { crearLabor } from "@/lib/agro/labores";
import { crearGasto } from "@/lib/agro/gastos";
import { adminId, limpiar } from "./helpers";

const f = (s: string) => new Date(`${s}T00:00:00Z`);
beforeEach(async () => { await limpiar(); });

describe("FB-276: rendimientos en pesos o en dólares", () => {
  it("convierte cada componente y usa los importes ya cargados en dólares", async () => {
    const u = await adminId();
    const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    const a = await prisma.campo.create({ data: { nombre: "A" } });
    const l = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "100" } });
    const s = await prisma.siembra.create({ data: { nombre: "s", campaniaId: camp.id, loteId: l.id, cultivoId: soja.id, superficieSembrada: "100" } });
    await prisma.cotizacion.createMany({ data: [
      { tipo: "DOLAR", fecha: f("2026-10-01"), valor: "1000", fuente: "MANUAL" }, { tipo: "DOLAR", fecha: f("2027-04-01"), valor: "1250", fuente: "MANUAL" },
      { tipo: "DOLAR_DIVISA", fecha: f("2026-10-01"), valor: "1100", fuente: "MANUAL" },
    ] });
    const tipo = await prisma.tipoLabor.upsert({ where: { nombre: "Siembra" }, create: { nombre: "Siembra" }, update: {} });
    const cont = await prisma.proveedor.create({ data: { razonSocial: "Cont" } });
    // Servicio US$ 20/ha × 100 = US$ 2.000 (divisa 1.100 → $ 2.200.000); insumo a mano $ 500.000 total (→ US$ 500 con el billete del 01/10)
    await crearLabor({ fecha: "2026-10-01", campaniaId: String(camp.id), campoId: String(a.id), loteId: String(l.id), tipoLaborId: String(tipo.id), hectareas: "100", servicio: "TERCERO", contratistaId: String(cont.id), precioHa: "20", monedaPrecio: "USD", insumos: [], insumosManuales: [{ descripcion: "X", categoria: "OTRO", valor: "500000", modo: "ARS" }] }, u);
    // Gasto US$ 1.000 (divisa 1.100) repartido todo a esta siembra
    const cat = await prisma.categoriaGasto.upsert({ where: { nombre: "Otros FB-276" }, update: {}, create: { nombre: "Otros FB-276" } });
    await crearGasto({ fecha: "2026-10-01", ciclo: "2026/2027", categoriaId: String(cat.id), descripcion: "g", importe: "1000", moneda: "USD", clase: "INDIRECTO", metodo: "HECTAREAS" }, u);
    // Cosecha 100 t × $ 300.000 el 01/04 (dólar 1.250) = US$ 24.000
    await prisma.cosecha.create({ data: { siembraId: s.id, fecha: f("2027-04-01"), toneladas: "100", precioTn: "300000", ingreso: "30000000" } });
    const r = await resultadoDeSiembra(s.id);
    const x = resultadoEnDolares(r, await cargarTabla(["DOLAR"]));
    const v = (k: keyof typeof x.resultado) => x.resultado[k]?.toString();
    expect([v("labores"), v("gastos"), v("ingreso"), v("costoTotal"), v("margen"), v("costoHa"), x.faltaDolar]).toEqual(["2000", "1000", "24000", "3454.55", "20545.45", "34.55", false]);
    // El insumo a mano en pesos sin dólar divisa propio: cargado con importe_usd (divisa 1.100) → 454,55
    expect(v("insumos")).toBe("454.55");
  });
});
