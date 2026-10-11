import { describe, expect, it } from "vitest";
import { permisosEfectivos } from "@/lib/auth-core";
import { todosLosPermisos, permisoHabilitado } from "@/lib/permisos-catalogo";
import { NAVEGACION } from "@/lib/nav";

describe("FB-082: Finanzas deshabilitado para todos", () => {
  it("ni el administrador ni un permiso propio concedido otorgan los permisos de Finanzas", () => {
    const todos = todosLosPermisos();
    const admin = permisosEfectivos("ADMINISTRADOR", todos, []);
    for (const p of ["facturacion.ver", "cobranzas.ver", "comprobantes_proveedores.ver", "pagos.ver", "cuentas_corrientes.ver", "tesoreria.ver"]) expect(admin).not.toContain(p);
    expect(admin).toContain("viajes.ver");
    expect(admin).toContain("pagos_choferes.ver"); // pagos a choferes no es Finanzas
    expect(permisosEfectivos("ADMINISTRACION", ["viajes.ver"], [{ codigo: "tesoreria.ver", tipo: "CONCEDER" }])).toEqual(["viajes.ver"]);
  });

  it("el grupo Finanzas del menú queda vacío para cualquier usuario", () => {
    const finanzas = NAVEGACION.find((g) => g.titulo === "Finanzas");
    for (const i of finanzas?.items ?? []) expect([i.permiso].flat().some(permisoHabilitado)).toBe(false);
  });
});
