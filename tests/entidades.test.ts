import { describe, expect, it } from "vitest";
import { obtenerEntidad, ENTIDADES, permisoDe } from "@/lib/entidades/catalogo";
import { validarEntidad } from "@/lib/entidades/validacion";
import { todosLosPermisos } from "@/lib/permisos-catalogo";

const def = (s: string) => obtenerEntidad(s)!;

describe("definición de entidades", () => {
  it("todas las entidades usan permisos existentes en el catálogo", () => {
    const todos = new Set(todosLosPermisos());
    for (const e of ENTIDADES) for (const a of ["ver", "crear", "editar", "anular", "exportar"] as const) {
      if (e.permiso === "configuracion" && a === "exportar") continue;
      expect(todos.has(permisoDe(e, a)), `${e.slug}.${a}`).toBe(true);
    }
  });
  it("columnas refieren a campos definidos y la búsqueda a campos o columnas generadas", () => {
    const generadas: Record<string, string[]> = { siembras: ["nombre"] };
    for (const e of ENTIDADES) {
      const nombres = new Set(e.campos.map((c) => c.nombre));
      for (const c of e.columnas) expect(nombres.has(c), `${e.slug}.${c}`).toBe(true);
      for (const c of e.busqueda) expect(nombres.has(c) || (generadas[e.slug] ?? []).includes(c), `${e.slug}.${c}`).toBe(true);
    }
  });
});

describe("validarEntidad", () => {
  it("campo: obligatorios, productiva ≤ total (el vencimiento va en cada contrato, FB-181)", () => {
    const r = validarEntidad(def("campos"), { nombre: "", superficieTotal: "100", superficieProductiva: "150", tenencia: "ALQUILADO" }, "alta");
    expect(r.errores.nombre).toBeDefined();
    expect(r.errores.superficieProductiva).toMatch(/superar/);
    expect(r.errores.vencimientoContrato).toBeUndefined();
  });
  it("campo válido convierte decimales en formato argentino a string exacto", () => {
    const r = validarEntidad(def("campos"), { nombre: "A", superficieTotal: "1.250,55", tenencia: "PROPIO" }, "alta");
    expect(r.errores).toEqual({});
    expect(r.datos.superficieTotal).toBe("1250.55");
    expect(r.datos.superficieProductiva).toBeNull();
  });
  it("chofer: DNI con puntos se normaliza; inválido se rechaza", () => {
    const ok = validarEntidad(def("choferes"), { apellido: "A", nombre: "B", dni: "28.123.456", estado: "ACTIVO" }, "alta");
    expect(ok.errores).toEqual({});
    expect(ok.datos.dni).toBe("28123456");
    const mal = validarEntidad(def("choferes"), { apellido: "A", nombre: "B", dni: "12", estado: "ACTIVO" }, "alta");
    expect(mal.errores.dni).toBeDefined();
  });
  it("porcentaje fuera de rango", () => {
    const r = validarEntidad(def("choferes"), { apellido: "A", nombre: "B", dni: "28123456", estado: "ACTIVO", porcentajeComision: "150" }, "alta");
    expect(r.errores.porcentajeComision).toMatch(/Máximo/);
  });
  it("opciones fuera de la lista se rechazan (no se confía en el formulario)", () => {
    const r = validarEntidad(def("clientes"), { razonSocial: "X", condicionFiscal: "INVENTADA" }, "alta");
    expect(r.errores.condicionFiscal).toBeDefined();
  });
  it("en edición se ignoran los campos solo-alta (estado del equipo)", () => {
    const r = validarEntidad(def("camiones"), { interno: "C1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", tipoId: "1", estadoId: "" }, "edicion");
    expect(r.errores).toEqual({});
    expect("estadoId" in r.datos).toBe(false);
  });
  it("fecha fin anterior a inicio en campaña", () => {
    const r = validarEntidad(def("campanias"), { nombre: "2026/2027", estado: "PLANIFICADA", fechaInicio: "2026-10-01", fechaFin: "2026-01-01" }, "alta");
    expect(r.errores.fechaFin).toBeDefined();
  });
});
