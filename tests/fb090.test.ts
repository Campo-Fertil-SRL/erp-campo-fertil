import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { permisosInicialesDeRol } from "@/lib/permisos-catalogo";
import { confirmarImportacionCombustible, prepararImportacionCombustible } from "@/lib/flota/importarCombustible";
import { NAVEGACION } from "@/lib/nav";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });
const equipo = async (interno: string, patente: string, categoria = "CAMION") => {
  const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
  return prisma.equipo.create({ data: { interno, patente, tipoId: tipo.id, categoria, estadoId: est.id } as never });
};

describe("FB-090: importar combustible (solo Administración)", () => {
  it("el permiso de importar es solo de los administradores y el menú junta las dos importaciones", () => {
    for (const r of ["ADMINISTRADOR", "ADMINISTRACION"]) expect(permisosInicialesDeRol(r)).toContain("combustible.importar");
    for (const r of ["LOGISTICA", "MANTENIMIENTO", "CAMPO"]) {
      const p = permisosInicialesDeRol(r);
      expect(p).not.toContain("combustible.importar");
      expect(p).not.toContain("km_equipos.editar");
    }
    expect(NAVEGACION.find((g) => g.titulo === "Flota")?.items.find((i) => i.href === "/importar/flota")?.permiso).toEqual(["km_equipos.editar", "combustible.importar"]);
  });

  it("importa con precio por litro calculado, da de alta proveedores y no duplica", async () => {
    const c = await equipo("12", "AA123BB");
    await equipo("A1", "AC000AA", "ACOPLADO");
    await prisma.proveedor.create({ data: { razonSocial: "YPF S.A." } });
    const enc = ["Día", "Proveedor", "Dominio", "Importe", "Litros"];
    const p = await prepararImportacionCombustible([enc,
      ["01/10/2026", "YPF SA", "AA 123 BB", "1.250.000", "820"],
      ["02/10/2026", "Estación El Cruce", "12", "980500,5", "640,3"],
      ["03/10/2026", "estacion el cruce", "AA123BB", "100000", "60"],
      ["03/10/2026", "YPF", "AA123BB", "100000", "60"], // repetida
      ["04/10/2026", "YPF", "AC000AA", "1000", "1"], // acoplado
      ["04/10/2026", "YPF", "ZZ999ZZ", "1000", "1"],
      ["04/10/2026", "YPF", "AA123BB", "1000", "0"],
    ]);
    expect(p.filas.map((f) => f.errores.length > 0)).toEqual([false, false, false, true, true, true, true]);
    expect([p.filas[0].proveedor, p.filas[0].precioLitro, p.filas[1].precioLitro, p.filas[1].proveedorNuevo]).toEqual(["YPF S.A.", "1524.39", "1531.31", true]);
    const r = await confirmarImportacionCombustible(p.filas.filter((f) => !f.errores.length), actor);
    expect(r).toMatchObject({ ok: true, r: { cargas: 3, proveedoresNuevos: 1, litros: "1520.30", importe: "2330500.50" } });
    expect(await prisma.proveedor.count({ where: { razonSocial: "Estación El Cruce" } })).toBe(1);
    expect(await prisma.cargaCombustible.count({ where: { equipoId: c.id, tanqueLleno: false } })).toBe(3);
    // Volver a importar lo mismo: todo duplicado
    const p2 = await prepararImportacionCombustible([enc, ["01/10/2026", "YPF SA", "AA123BB", "1250000", "820"]]);
    expect(p2.filas[0].errores.join()).toMatch(/ya está cargada/);
  });
});
