import { describe, expect, it } from "vitest";
import { permisosEfectivos } from "@/lib/auth-core";
import { todosLosPermisos, permisoHabilitado } from "@/lib/permisos-catalogo";
import { NAVEGACION } from "@/lib/nav";

describe("FB-082: Finanzas deshabilitado para todos", () => {
  it("ni el administrador ni un permiso propio concedido otorgan los permisos de Finanzas", () => {
    const todos = todosLosPermisos();
    const admin = permisosEfectivos("ADMINISTRADOR", todos, []);
    for (const p of ["facturacion.ver", "cobranzas.ver", "comprobantes_proveedores.ver", "pagos.ver", "cuentas_corrientes.ver"]) expect(admin).not.toContain(p);
    expect(admin).toContain("tesoreria.ver"); // FB-282: Caja y bancos vuelve a estar habilitado
    expect(admin).toContain("viajes.ver");
    expect(admin).toContain("pagos_choferes.ver"); // pagos a choferes no es Finanzas
    expect(permisosEfectivos("ADMINISTRACION", ["viajes.ver"], [{ codigo: "cobranzas.ver", tipo: "CONCEDER" }])).toEqual(["viajes.ver"]);
  });

  it("del grupo Finanzas del menú quedan Caja y bancos (FB-282) y Sueldos (FB-350)", () => {
    const finanzas = NAVEGACION.find((g) => g.titulo === "Finanzas");
    expect((finanzas?.items ?? []).filter((i) => [i.permiso].flat().some(permisoHabilitado)).map((i) => i.href)).toEqual(["/tesoreria", "/sueldos"]); // FB-350: Sueldos
  });
});
