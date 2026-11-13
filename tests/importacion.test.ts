import { beforeEach, describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { leerCsv, leerArchivo, plantillaCsv, prepararImportacion, confirmarImportacion } from "@/lib/importacion";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;
let actor = 0;

beforeEach(async () => {
  await limpiar();
  actor = await adminId();
});

/** Excel mínimo (.xlsx) con textos en línea, para probar la lectura sin depender de un archivo externo. */
function xlsx(filas: string[][]): Buffer {
  const col = (i: number) => String.fromCharCode(65 + i);
  const hoja = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${filas
    .map((f, r) => `<row r="${r + 1}">${f.map((v, c) => `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join("")}</row>`)
    .join("")}</sheetData></worksheet>`;
  const archivos = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(hoja),
  };
  return Buffer.from(zipSync(archivos));
}

describe("importación de maestros", () => {
  it("lee CSV con ; o , y comillas, y arma la plantilla con los títulos", () => {
    expect(leerCsv('Razón social;CUIT\n"Acopio; SA";30-12345678-9\n')).toEqual([["Razón social", "CUIT"], ["Acopio; SA", "30-12345678-9"]]);
    expect(leerCsv("a,b\r\n1,\"x \"\"y\"\"\"\r\n")).toEqual([["a", "b"], ["1", 'x "y"']]);
    const p = plantillaCsv(def("clientes"));
    expect(p.split("\r\n")[0]).toContain("Razón social *;CUIT;Condición fiscal");
  });

  it("valida cada fila (opciones, relaciones, repetidos) y confirma solo las correctas, auditadas", async () => {
    const matriz = await leerArchivo("camiones.xlsx", xlsx([
      ["Interno", "Patente", "Tipo", "Marca", "Modelo", "Año", "Estado", "Columna extra"],
      ["C-10", "AB123CD", "camion tractor", "Scania", "R450", "2019", "Disponible", "x"],
      ["C-11", "AE456CD", "Camión tractor", "Volvo", "FH", "2020", "disponible", ""],
      ["C-10", "AF789EF", "Camión tractor", "Iveco", "S-Way", "2021", "Disponible", ""],
      ["C-12", "patente mala", "Semirremolque", "Otra", "X", "1800", "Volando", ""],
    ]));
    const previa = await prepararImportacion(def("camiones"), matriz);
    expect(previa.columnas.find((c) => c.titulo === "Columna extra")?.campo).toBeNull();
    expect(previa.faltantes).toEqual([]);
    const [a, b, c, d] = previa.filas;
    expect([a.errores, b.errores]).toEqual([{}, {}]);
    expect(c.errores.interno).toMatch(/Repetido en la fila 2/);
    expect(Object.keys(d.errores).sort()).toEqual(["anio", "estadoId", "patente", "tipoId"]);
    const r = await confirmarImportacion(def("camiones"), [a, b], actor);
    expect(r).toEqual({ creados: 2, completados: 0, sinCambios: 0, errores: [] });
    const cam = await prisma.equipo.findUniqueOrThrow({ where: { interno: "C-10" }, include: { tipo: true, historialEstados: true } });
    expect([cam.categoria, cam.tipo.nombre, cam.patente, cam.historialEstados.length]).toEqual(["CAMION", "Camión tractor", "AB123CD", 1]);
    // volver a confirmar las mismas filas: el servidor revalida, reconoce el ya cargado y no lo duplica (FB-023)
    const otra = await confirmarImportacion(def("camiones"), [a], actor);
    expect(otra).toEqual({ creados: 0, completados: 0, sinCambios: 1, errores: [] });
    // otra patente con el mismo interno sigue siendo un duplicado rechazado
    const dup = await confirmarImportacion(def("camiones"), [{ n: 9, valores: { ...a.valores, patente: "AG111AA" } }], actor);
    expect(dup.errores[0]?.mensaje).toMatch(/Ya existe/);
    expect(await prisma.auditoria.count({ where: { modulo: "camiones", operacion: "CREAR" } })).toBe(2);
  });

  it("CSV de clientes con fechas y columnas faltantes", async () => {
    const sinRazon = await prepararImportacion(def("clientes"), leerCsv("CUIT;Localidad\n30-12345678-9;Villaguay\n"));
    expect(sinRazon.faltantes).toEqual(["Razón social"]);
    const lotes = await prepararImportacion(def("campos"), leerCsv("Nombre;Superficie total (ha);Tenencia;Vencimiento del contrato\nLa Esperanza;850,5;Alquilado;31/05/2027\n"));
    expect(lotes.filas[0].errores).toEqual({});
    expect(lotes.filas[0].valores).toMatchObject({ tenencia: "ALQUILADO" }); // FB-181: el vencimiento va en el contrato, no en el campo
    const r = await confirmarImportacion(def("campos"), lotes.filas, actor);
    expect(r.creados).toBe(1);
    expect((await prisma.campo.findFirstOrThrow()).superficieTotal!.toString()).toBe("850.5");
  });
});
