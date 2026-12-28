// FB-496: movimiento interno: consumo para la campaña sin un campo en especial. Sale del stock al costo promedio y el costo
// entra a la campaña como gasto general repartido por hectáreas entre sus siembras. Si algo falla, no se registra nada.
import { beforeEach, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ingresarStock } from "@/lib/agro/stock";
import { registrarMovimientoInterno } from "@/lib/agro/movimientoInterno";
import { adminId, limpiar } from "./helpers";

beforeEach(async () => { await limpiar(); });

it("FB-496: sale del stock y el costo se reparte por hectáreas en la campaña", async () => {
  const u = await adminId();
  const dep = await prisma.deposito.upsert({ where: { nombre: "Depósito FB-496" }, update: { activo: true }, create: { nombre: "Depósito FB-496" } });
  const gasoil = await prisma.articulo.create({ data: { nombre: "Gasoil FB-496", tipo: "COMBUSTIBLE", unidad: "LITRO" } });
  await ingresarStock({ articuloId: gasoil.id, depositoId: dep.id, cantidad: "1000", costoUnitario: "1200", fecha: new Date("2026-10-01T00:00:00Z") }, u);
  const fecha = new Date("2026-10-15T00:00:00Z");
  const mover = (cantidad: string, ciclo = "2026/2027") => registrarMovimientoInterno({ ciclo, motivo: "Casilla y generador", fecha, renglones: [{ articuloId: gasoil.id, depositoId: dep.id, cantidad }] }, u);
  // Sin siembras en la campaña: no deja (y no toca el stock)
  expect(await mover("100")).toMatchObject({ ok: false, error: expect.stringMatching(/No hay siembras/) });
  const soja = await prisma.cultivo.upsert({ where: { nombre: "Soja" }, update: {}, create: { nombre: "Soja" } });
  const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
  const a = await prisma.campo.create({ data: { nombre: "La Loma" } }), b = await prisma.campo.create({ data: { nombre: "El Bajo" } });
  const la = await prisma.lote.create({ data: { campoId: a.id, nombre: "1", superficie: "300" } });
  const lb = await prisma.lote.create({ data: { campoId: b.id, nombre: "1", superficie: "100" } });
  await prisma.siembra.create({ data: { nombre: "s1", campaniaId: camp.id, loteId: la.id, cultivoId: soja.id, superficieSembrada: "300" } });
  await prisma.siembra.create({ data: { nombre: "s2", campaniaId: camp.id, loteId: lb.id, cultivoId: soja.id, superficieSembrada: "100" } });
  // Más de lo que hay: no se registra nada
  expect(await mover("5000")).toMatchObject({ ok: false, error: expect.stringMatching(/Stock insuficiente/) });
  expect(await prisma.gastoAgricola.count()).toBe(0);
  // 100 l × $ 1.200 = $ 120.000, repartido 300 ha / 100 ha
  const r = await mover("100");
  if (!r.ok) throw new Error(r.error);
  const s = await prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: gasoil.id, depositoId: dep.id } } });
  expect(s.cantidad.toString()).toBe("900");
  const mov = await prisma.movimientoStock.findFirstOrThrow({ where: { tipo: "INTERNO" } });
  expect([mov.cantidad.toString(), mov.costoTotal.toString(), mov.gastoAgricolaId, mov.observaciones]).toEqual(["-100", "120000", r.gastoId, "Campaña 2026/2027: Casilla y generador"]);
  const g = await prisma.gastoAgricola.findUniqueOrThrow({ where: { id: r.gastoId! }, include: { categoria: true, distribucion: { orderBy: { importe: "desc" } } } });
  expect([g.importe.toString(), g.ciclo, g.clase, g.metodo, g.categoria.nombre, g.campoId]).toEqual(["120000", "2026/2027", "GENERAL", "HECTAREAS", "Consumos internos de stock", null]);
  expect(g.distribucion.map((x) => x.importe.toString())).toEqual(["90000", "30000"]);
});
