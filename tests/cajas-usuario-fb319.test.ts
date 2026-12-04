import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { crearUsuario, guardarCuentasUsuario } from "@/lib/usuarios";
import { iniciarSesion, validarToken } from "@/lib/auth-core";
import { errorCuentasFormulario, puedeVerCuenta } from "@/lib/finanzas/accesoCuentas";
import { saldosCuentas } from "@/lib/finanzas/tesoreria";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { adminId, limpiar } from "./helpers";

describe("FB-319: cajas y bancos que ve cada usuario", () => {
  let actor = 0;
  beforeEach(async () => { await limpiar(); actor = await adminId(); });

  it("sin elegir ve todas; con algunas, solo esas (saldos, selectores y formularios); el admin siempre todas", async () => {
    const [a, b, c] = [await prisma.cuentaTesoreria.create({ data: { nombre: "Caja A", tipo: "CAJA" } }), await prisma.cuentaTesoreria.create({ data: { nombre: "Caja B", tipo: "CAJA" } }), await prisma.cuentaTesoreria.create({ data: { nombre: "Banco C", tipo: "BANCO" } })];
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    const r = await crearUsuario({ nombre: "Uno", email: "uno@x.com", rolId: rol.id, password: "Clave1234" }, actor);
    if (!r.ok) throw new Error("usuario");
    const sesion = async () => { const s = await iniciarSesion("uno@x.com", "Clave1234", {}); if (!s.ok) throw new Error(s.error); return (await validarToken(s.token))!; };

    let u = await sesion();
    expect(u.cuentas).toBeNull();
    expect((await saldosCuentas(false, u)).length).toBe(3);

    await expect(guardarCuentasUsuario(r.id, false, [], actor)).rejects.toThrow(/al menos una/);
    await guardarCuentasUsuario(r.id, false, [a.id, b.id, 99999], actor);
    u = await sesion();
    expect(u.cuentas).toEqual([a.id, b.id].sort((x, y) => x - y));
    expect((await saldosCuentas(false, u)).map((s) => s.cuenta.nombre).sort()).toEqual(["Caja A", "Caja B"]);
    expect((await opcionesCuentas(u)).map((o) => o.valor).sort()).toEqual([String(a.id), String(b.id)].sort());
    expect(puedeVerCuenta(u, c.id)).toBe(false);
    const f = new FormData(); f.append("desdeId", String(a.id)); f.append("haciaId", String(c.id));
    expect(await errorCuentasFormulario(u, f)).toMatch(/Banco C/);
    const ok = new FormData(); ok.append("medCuenta", String(a.id)); ok.append("medCuenta", String(b.id));
    expect(await errorCuentasFormulario(u, ok)).toBeNull();

    // Vuelve a «todas»
    await guardarCuentasUsuario(r.id, true, [a.id], actor);
    expect((await sesion()).cuentas).toBeNull();

    // El administrador no se restringe
    await expect(guardarCuentasUsuario(actor, false, [a.id], actor)).rejects.toThrow(/Administrador/);
  });
});
