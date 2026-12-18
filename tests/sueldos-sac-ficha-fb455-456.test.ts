// FB-455: importar recibos no cambia la ficha de los empleados que ya están cargados; la ficha muestra solo lo que se
// usa (lo que no se muestra no se borra al guardar). FB-456: el SAC liquidado aparte queda como «DIC26 SAC», al lado de
// «DIC26», con sus propios importes, pagos y archivo del banco (sin Plus ni adelantos).
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarPlus, crearAdelantoSueldo, detallePeriodo, editarEmpleado, listadoPeriodos, pagarSueldos } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco } from "@/lib/sueldos/archivoBanco";
import { etiquetaLiquidacion, pareceSac } from "@/lib/sueldos/tipos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", B = "27111111117";
const fila = (leg: string, nom: string, cuil: string, gre: string, rem: number, nor: number, ret: number) => [leg, nom, "24-May-16", cuil, gre, "X", String(rem), String(nor), String(ret), String(Math.round((rem + nor + ret) * 100) / 100)];

describe("FB-455 / FB-456: ficha del empleado y SAC aparte", () => {
  let u = 0, rs = 0, caja = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
    caja = (await prisma.cuentaTesoreria.create({ data: { nombre: "Caja sueldos", tipo: "CAJA" } })).id;
  });

  async function importar(matriz: string[][], archivo: string, tipo?: string) {
    const pv = await prepararImportacionSueldos(matriz, { archivo, tipo });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    return { ...r, pv };
  }

  it("FB-455: a los empleados ya cargados la importación no les cambia la ficha; solo crea los nuevos", async () => {
    await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100)], "Resumen_CF_11-2026.xlsx");
    const juan = await prisma.empleado.findFirstOrThrow({ where: { cuil: { contains: "12345678" } } });
    await prisma.empleado.update({ where: { id: juan.id }, data: { nombre: "Pérez, Juan", legajo: "77", gremio: "COM", categoria: "ADM", banco: "Galicia", activo: false } });
    const r = await importar([ENC, fila("1", "PEREZ JUAN CARLOS", A, "ETA", 1200, 0, -100), fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400)], "Resumen_CF_12-2026.xlsx");
    expect(r.nuevos).toBe(1);
    expect(await prisma.empleado.findUniqueOrThrow({ where: { id: juan.id } })).toMatchObject({ nombre: "Pérez, Juan", legajo: "77", gremio: "COM", categoria: "ADM", banco: "Galicia", activo: false });
    // Su sueldo del mes sí se carga
    const det = (await detallePeriodo(r.periodoId))!;
    expect(det.filas.find((f) => f.l.empleadoId === juan.id)?.l.neto.toString()).toBe("1100");
  });

  it("FB-455: guardar la ficha sin gremio ni observaciones no los borra", async () => {
    await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100)], "Resumen_CF_11-2026.xlsx");
    const e = await prisma.empleado.findFirstOrThrow();
    await prisma.empleado.update({ where: { id: e.id }, data: { observaciones: "Ojo con el CBU", sueldoFijo: null } });
    expect((await editarEmpleado(e.id, { area: "PLANTA", esChofer: false, activo: true, banco: "Santander", cbu: "", centroCosto: "" }, u)).ok).toBe(true);
    expect(await prisma.empleado.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ area: "PLANTA", gremio: "ETA", observaciones: "Ojo con el CBU", banco: "Santander" });
  });

  it("FB-456: el SAC aparte queda como «DIC26 SAC» junto a «DIC26», sin tocarlo, sin Plus ni adelantos", async () => {
    expect(pareceSac("Recibos_CF_12-2026_SAC.pdf")).toBe(true);
    expect(pareceSac("Aguinaldo CF 12-2026.xlsx")).toBe(true);
    expect(pareceSac("Recibos_CF_12-2026.pdf")).toBe(false);
    expect(pareceSac("Resumen_Sacarias_12-2026.pdf")).toBe(false);
    const mes = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100), fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400)], "Resumen_CF_12-2026.xlsx");
    expect(mes.pv.tipo).toBe("MENSUAL");
    const juan = (await detallePeriodo(mes.periodoId))!.filas.find((f) => f.l.empleado.nombre === "PEREZ JUAN")!;
    expect((await cargarPlus(juan.l.id, "50000", u)).ok).toBe(true);
    const ad = await crearAdelantoSueldo({ empleadoId: String(juan.l.empleadoId), fecha: "2026-12-10", periodo: "2026-12", importe: "300", cuentaId: String(caja) }, u);
    if (!ad.ok) throw new Error(ad.error);

    // El SAC (por el nombre del archivo): otra liquidación del mismo mes, solo con quien lo cobra
    const sac = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 500, 0, -50)], "Resumen_CF_12-2026 SAC.xlsx");
    expect(sac.pv.tipo).toBe("SAC");
    expect(sac.pv.yaImportado).toBe(false);
    expect(sac.periodoId).not.toBe(mes.periodoId);
    const dm = (await detallePeriodo(mes.periodoId))!, ds = (await detallePeriodo(sac.periodoId))!;
    expect([etiquetaLiquidacion(dm.per), etiquetaLiquidacion(ds.per)]).toEqual(["DIC26", "DIC26 SAC"]);
    // El mes sigue igual (los dos empleados, Plus y adelanto); el SAC solo tiene su neto, sin Plus ni adelantos
    expect(dm.filas.map((f) => [f.l.empleado.nombre, f.l.neto.toString(), f.l.plus.toString(), f.adelantos.toString()])).toEqual([["PEREZ JUAN", "900", "50000", "300"], ["GOMEZ ANA", "1600", "0", "0"]]);
    expect(ds.filas.map((f) => [f.l.empleado.nombre, f.l.neto.toString(), f.l.plus.toString(), f.adelantos.toString(), f.aPagar.toString()])).toEqual([["PEREZ JUAN", "450", "0", "0", "450"]]);
    expect((await cargarPlus(ds.filas[0].l.id, "1000", u))).toMatchObject({ ok: false, error: expect.stringMatching(/SAC/) });
    // En el listado aparecen los dos, el SAC debajo del mes
    expect((await listadoPeriodos(rs)).map((p) => etiquetaLiquidacion(p.per))).toEqual(["DIC26", "DIC26 SAC"]);
    // Se paga aparte y tiene su propio archivo del banco
    const p = await pagarSueldos({ fecha: "2026-12-20", cuentaId: String(caja), items: [{ lineaId: ds.filas[0].l.id, importe: "450" }] }, u);
    if (!p.ok) throw new Error(p.error);
    expect((await detallePeriodo(sac.periodoId))!.totales.saldo.toString()).toBe("0");
    expect((await detallePeriodo(mes.periodoId))!.totales.pagado.toString()).toBe("0");
    await prisma.empleado.update({ where: { id: juan.l.empleadoId }, data: { cbu: "0110599520000001234567" } });
    const ds2 = (await detallePeriodo(sac.periodoId))!;
    expect(armarArchivoBanco(ds2.filas.map((f) => ({ ...f, pendiente: { recibo: f.l.neto, plus: f.l.plus } })) as never, ds2.per, "recibo").renglones[0].join(" ")).toContain("DIC26 SAC");
    // Volver a importar el SAC actualiza solo el SAC
    const sac2 = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 600, 0, -60)], "Resumen_CF_12-2026 SAC.xlsx");
    expect([sac2.periodoId, sac2.pv.yaImportado]).toEqual([sac.periodoId, true]);
    expect((await detallePeriodo(mes.periodoId))!.filas[0].l.neto.toString()).toBe("900");
    // Elegido a mano: un archivo sin «SAC» en el nombre también puede ir como SAC
    const otro = await importar([ENC, fila("2", "GOMEZ ANA", B, "COM", 100, 0, -10)], "Resumen_CF_06-2026.xlsx", "SAC");
    expect(etiquetaLiquidacion((await detallePeriodo(otro.periodoId))!.per)).toBe("JUN26 SAC");
  });
});
