import { beforeEach, describe, expect, it } from "vitest";
import readXlsxFile from "read-excel-file/node";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { leerArchivo, prepararImportacion, confirmarImportacion } from "@/lib/importacion";
import { confirmarImportacionCamposNuevos, confirmarImportacionLotes, prepararImportacionCamposNuevos, prepararImportacionLotes } from "@/lib/agro/importarCamposLotes";
import { HOJAS_CARGA, hojaDe, planillaDeCarga } from "@/lib/planillaCarga";
import { crearXlsx } from "@/lib/xlsx";
import { crear } from "@/lib/entidades/servicio";
import { limpiar, adminId } from "./helpers";

const HOY = new Date("2026-09-27T12:00:00Z");
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("planilla de carga en Excel (FB-023)", () => {
  it("tiene instrucciones, una hoja por dato a cargar con sus títulos y las fichas incompletas", async () => {
    const hojas = await readXlsxFile(await planillaDeCarga(HOY));
    const nombres = hojas.map((h) => h.sheet);
    expect(nombres[0]).toBe("Instrucciones");
    for (const { hoja } of HOJAS_CARGA) expect(nombres).toContain(hoja);
    expect(nombres).toContain("Fichas incompletas");
    const clientes = hojas.find((h) => h.sheet === "Clientes")!.data;
    expect(clientes[0]).toContain("Razón social *");
    expect(String(clientes[1][0])).toContain("borrar esta fila");
    const vehiculos = hojas.find((h) => h.sheet === "Tractores y acoplados")!.data;
    expect(vehiculos[0]).toContain("Tipo de vehículo *");
  });

  it("las hojas de campos y de lotes por campaña traen lo ya cargado y reimportarlas no duplica nada (FB-080)", async () => {
    const rc = await confirmarImportacionCamposNuevos((await prepararImportacionCamposNuevos([
      ["Campo", "Hectáreas totales", "Tenencia", "Forma del arrendamiento", "Moneda", "Valor por ha", "Ingeniero agrónomo"],
      ["El Rincon", "500", "Alquilado", "Monto por ha", "USD", "250", "Facundo"],
    ])).filas, actor);
    if (!rc.ok) throw new Error(rc.errores.join());
    const rl = await confirmarImportacionLotes((await prepararImportacionLotes([
      ["Campaña", "Campo", "Lote", "Hectáreas", "Uso", "Cultivo"],
      ["2026/2027", "El Rincon", "1", "37", "Agricultura", "Trigo"],
      ["2026/2027", "El Rincon", "2", "400", "Ganadería", ""],
    ])).filas, actor);
    if (!rl.ok) throw new Error(rl.errores.join());
    const libro = await planillaDeCarga(HOY);
    const campos = await leerArchivo("planilla.xlsx", libro, hojaDe("campos"));
    expect(campos.filter((f) => f[0] === "El Rincon")).toHaveLength(1);
    const p = await prepararImportacionCamposNuevos(campos);
    expect(p.filas.filter((f) => f.errores.length)).toEqual([]);
    const r2 = await confirmarImportacionCamposNuevos(p.filas, actor);
    expect(r2.ok && r2.r).toMatchObject({ creados: 0, actualizados: 1 });
    const lotes = await leerArchivo("planilla.xlsx", libro, hojaDe("lotes"));
    expect(lotes.filter((f) => f[1] === "El Rincon")).toHaveLength(2);
    const pl = await prepararImportacionLotes(lotes);
    expect(pl.filas.filter((f) => f.errores.length)).toEqual([]);
    const r3 = await confirmarImportacionLotes(pl.filas, actor);
    expect(r3.ok && r3.r).toMatchObject({ lotes: 0, siembras: 0, ganado: 0, siembrasActualizadas: 0, ganadoActualizado: 0 });
    // Las fichas incompletas listan lo cargado al que le faltan datos
    const pend = (await readXlsxFile(libro)).find((h) => h.sheet === "Fichas incompletas")!.data;
    expect(pend[0]).toEqual(["Tipo", "Registro", "Le falta"]);
  });

  it("cada módulo toma su hoja de la planilla completada y la importa (con la fila de ayuda y los números de fila reales)", async () => {
    const hojas = await readXlsxFile(await planillaDeCarga(HOY));
    const titulos = hojas.find((h) => h.sheet === "Clientes")!.data.slice(0, 2).map((f) => f.map((v) => String(v ?? "")));
    const col = (t: string) => titulos[0].indexOf(t);
    const fila = (v: Record<string, string>) => titulos[0].map((t) => v[t] ?? "");
    const completada = crearXlsx([
      { nombre: "Instrucciones", filas: [["…"]] },
      { nombre: "Choferes", filas: [["Nombre *"], ["Pedro"]] },
      { nombre: "Clientes", titulos: true, ayuda: true, filas: [...titulos, fila({ "Razón social *": "Acopio Norte SA", Localidad: "Villaguay" }), fila({ "Razón social *": "Molino Sur SRL" })] },
    ]);
    expect(col("Razón social *")).toBeGreaterThanOrEqual(0);
    const matriz = await leerArchivo("planilla-de-carga.xlsx", completada, hojaDe("clientes"));
    const previa = await prepararImportacion(obtenerEntidad("clientes")!, matriz);
    expect(previa.faltantes).toEqual([]);
    expect(previa.filas.map((f) => f.n)).toEqual([3, 4]);
    expect(previa.filas.flatMap((f) => Object.values(f.errores))).toEqual([]);
    const r = await confirmarImportacion(obtenerEntidad("clientes")!, previa.filas, actor);
    expect(r).toMatchObject({ creados: 2, completados: 0, sinCambios: 0 });
    expect((await prisma.cliente.findMany({ orderBy: { razonSocial: "asc" } })).map((c) => c.razonSocial)).toEqual(["Acopio Norte SA", "Molino Sur SRL"]);
    // Si se sube en un módulo cuya hoja no está, se avisa en vez de leer otra hoja
    await expect(leerArchivo("planilla-de-carga.xlsx", completada, hojaDe("proveedores"))).rejects.toThrow("no tiene la hoja «Proveedores»");
    // Un Excel común (sin hoja de instrucciones) se sigue leyendo desde su primera hoja
    const comun = crearXlsx([{ nombre: "Hoja1", filas: [["Razón social"], ["X"]] }]);
    expect(await leerArchivo("clientes.xlsx", comun, hojaDe("clientes"))).toEqual([["Razón social"], ["X"]]);
  });

  it("cada hoja trae lo ya cargado con lo que falta marcado, y reimportarla solo completa lo vacío (sin duplicar ni pisar)", async () => {
    const cli = obtenerEntidad("clientes")!;
    const a = await crear(cli, { razonSocial: "Acopio Norte SA", telefono: "111" }, actor);
    expect(a.ok).toBe(true);
    expect((await crear(cli, { razonSocial: "Molino Sur SRL", cuit: "30-71234567-1", condicionFiscal: "RI", localidad: "Villaguay" }, actor)).ok).toBe(true);
    const libro = await planillaDeCarga(HOY);
    const hoja = (await readXlsxFile(libro)).find((h) => h.sheet === "Clientes")!.data.map((f) => f.map((v) => String(v ?? "")));
    const t = hoja[0], col = (x: string) => t.findIndex((y) => y.replace(" *", "") === x);
    expect(t.at(-1)).toBe("Le falta (no se importa)");
    const acopio = hoja.find((f) => f[col("Razón social")] === "Acopio Norte SA")!;
    expect(acopio[col("Teléfono")]).toBe("111");
    expect(acopio.at(-1)).toContain("localidad");
    expect(hoja.find((f) => f[col("Razón social")] === "Molino Sur SRL")!.at(-1)).toBe("");
    // La empresa completa la localidad, cambia el teléfono (no se pisa) y agrega un cliente nuevo
    acopio[col("Localidad")] = "Villaguay";
    acopio[col("Teléfono")] = "222";
    const nueva = t.map(() => ""); nueva[col("Razón social")] = "Cooperativa Nueva";
    const matriz = [...hoja, nueva];
    const previa = await prepararImportacion(cli, matriz);
    const fila = (n: string) => previa.filas.find((f) => f.valores.razonSocial === n)!;
    expect(fila("Acopio Norte SA").existente).toEqual({ completa: ["Localidad"], distintos: ["Teléfono"] });
    expect(fila("Molino Sur SRL").existente).toEqual({ completa: [], distintos: [] });
    expect(fila("Cooperativa Nueva").existente).toBeUndefined();
    expect(previa.filas.flatMap((f) => Object.values(f.errores))).toEqual([]);
    const r = await confirmarImportacion(cli, previa.filas, actor);
    expect(r).toEqual({ creados: 1, completados: 1, sinCambios: 1, errores: [] });
    const acopioDb = await prisma.cliente.findFirstOrThrow({ where: { razonSocial: "Acopio Norte SA" } });
    expect([acopioDb.localidad, acopioDb.telefono]).toEqual(["Villaguay", "111"]);
    expect(await prisma.cliente.count()).toBe(3);
    // Volver a subir lo mismo no cambia nada; sin permiso de edición no se completa
    expect(await confirmarImportacion(cli, previa.filas, actor)).toEqual({ creados: 0, completados: 0, sinCambios: 3, errores: [] });
    acopio[col("Contacto")] = "Juan";
    const sinPermiso = await confirmarImportacion(cli, (await prepararImportacion(cli, [hoja[0], acopio])).filas, actor, false);
    expect(sinPermiso.errores[0].mensaje).toContain("no tenés permiso");
  });
});
