import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { baseSinDatos, borrarDemo, crearUsuariosDemo, USUARIOS_DEMO } from "@/lib/demo";
import { limpiar } from "./helpers";

describe("datos y usuarios demo para las pruebas online (FB-055)", () => {
  beforeEach(async () => { await limpiar(); await prisma.usuario.deleteMany({ where: { email: { endsWith: "@demo.erp" } } }); });

  it("un usuario demo por rol, que se desactivan al eliminar los datos demo", async () => {
    expect(await crearUsuariosDemo()).toMatch(/administrador@demo\.erp/);
    const us = await prisma.usuario.findMany({ where: { email: { endsWith: "@demo.erp" } }, include: { rol: true } });
    expect(us.map((u) => u.rol.codigo).sort()).toEqual(USUARIOS_DEMO.map((d) => d.rol).sort());
    expect(us.every((u) => u.passwordHash.startsWith("$2"))).toBe(true); // nunca en texto plano
    await crearUsuariosDemo(); // idempotente
    expect(await prisma.usuario.count({ where: { email: { endsWith: "@demo.erp" } } })).toBe(5);
    await borrarDemo();
    expect(await prisma.usuario.count({ where: { email: { endsWith: "@demo.erp" }, activo: true } })).toBe(0);
  });

  it("la carga automática solo procede con la base vacía (nunca con datos reales)", async () => {
    expect(await baseSinDatos()).toBe(true);
    await prisma.cliente.create({ data: { razonSocial: "Cliente real SA" } });
    expect(await baseSinDatos()).toBe(false);
  });
});
