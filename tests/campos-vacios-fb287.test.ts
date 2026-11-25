import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { actualizar, crear } from "@/lib/entidades/servicio";
import { adminId, limpiar } from "./helpers";

describe("FB-287: campos opcionales que en la base no admiten vacío", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("una cuenta de caja con el saldo inicial vacío se guarda con saldo 0 (antes daba error)", async () => {
    const def = obtenerEntidad("cuentas-tesoreria")!;
    const r = await crear(def, { nombre: "CAJA MAURI - PLANTA", tipo: "CAJA", banco: "MERCADO PAGO", saldoInicial: "" }, actor);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await prisma.cuentaTesoreria.findUniqueOrThrow({ where: { id: r.id } })).saldoInicial.toString()).toBe("0");
    expect((await actualizar(def, r.id, { nombre: "CAJA MAURI - PLANTA", tipo: "CAJA", saldoInicial: "150.000" }, actor)).ok).toBe(true);
    expect((await prisma.cuentaTesoreria.findUniqueOrThrow({ where: { id: r.id } })).saldoInicial.toString()).toBe("150000");
    expect((await actualizar(def, r.id, { nombre: "CAJA MAURI - PLANTA", tipo: "CAJA", saldoInicial: "" }, actor)).ok).toBe(true);
    expect((await prisma.cuentaTesoreria.findUniqueOrThrow({ where: { id: r.id } })).saldoInicial.toString()).toBe("0");
  });

  it("una categoría de gasto de flota sin orden queda con 100", async () => {
    const def = obtenerEntidad("categorias-gasto-flota")!;
    const valores = Object.fromEntries(def.campos.filter((c) => c.requerido).map((c) => [c.nombre, c.opciones?.[0]?.valor ?? "Prueba FB-287"]));
    const r = await crear(def, { ...valores, orden: "" }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    expect((await prisma.categoriaGastoFlota.findUniqueOrThrow({ where: { id: r.id } })).orden).toBe(100);
    await prisma.categoriaGastoFlota.delete({ where: { id: r.id } });
  });
});
