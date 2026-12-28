// FB-485: liquidación final aparte («NOV26 Final»): del contador, Plus a mano, descuenta adelantos y da de baja.
import { beforeEach, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { borrarPeriodoSueldo, cargarAjustePlus, cargarPlus, crearAdelantoSueldo, detallePeriodo, pagarSueldos } from "@/lib/sueldos/sueldos";
import { etiquetaLiquidacion } from "@/lib/sueldos/tipos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const JUAN = ["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "1000", "0", "-100", "900"];
const ANA = ["2", "GOMEZ ANA", "24-May-16", "27111111117", "COM", "X", "2000", "0", "-200", "1800"];
let u = 0, rs = 0;
beforeEach(async () => { await limpiar(); u = await adminId(); rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id; });
const importar = async (filas: string[][], archivo: string, extra: { tipo?: string } = {}) => {
  const pv = await prepararImportacionSueldos([ENC, ...filas], { archivo, tipo: extra.tipo, periodo: "2026-11", razonSocialId: rs });
  return { pv, r: await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas: pv.filas }, u) };
};

it("FB-485: la final queda aparte, da de baja, lleva los adelantos y el Plus a mano", async () => {
  const m = await importar([JUAN, ANA], "Resumen_CF_11-2026.xlsx");
  if (!m.r.ok) throw new Error(m.r.error);
  const juan = (await prisma.empleado.findFirstOrThrow({ where: { nombre: "PEREZ JUAN" } }));
  await prisma.empleado.update({ where: { id: juan.id }, data: { cobraPlus: true } });
  const ad = await crearAdelantoSueldo({ empleadoId: String(juan.id), fecha: "2026-11-10", periodo: "2026-11", importe: "300", cuentaId: "" }, u);
  if (!ad.ok) throw new Error(ad.error);
  // El nombre dice «final»: va como liquidación final
  const f = await importar([["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "5000", "0", "-500", "4500"]], "Liquidacion final CF 11-2026.xlsx");
  expect(f.pv.tipo).toBe("FINAL");
  if (!f.r.ok) throw new Error(f.r.error);
  const fin = (await detallePeriodo(f.r.periodoId))!;
  expect(etiquetaLiquidacion(fin.per)).toBe("NOV26 LF");
  // Queda de baja (inactivo)
  expect((await prisma.empleado.findUniqueOrThrow({ where: { id: juan.id } })).activo).toBe(false);
  // Los adelantos van contra la final (no contra el mensual)
  const lf = fin.filas[0];
  expect([lf.l.plus.toString(), lf.adelantos.toString(), lf.aPagar.toString()]).toEqual(["0", "300", "4200"]);
  const men = (await detallePeriodo(m.r.periodoId))!;
  expect(men.filas.find((x) => x.l.empleadoId === juan.id)!.adelantos.toString()).toBe("0");
  // El Plus, a mano (sin ajuste)
  expect((await cargarPlus(lf.l.id, "1234,56", u)).ok).toBe(true);
  expect(await cargarAjustePlus(lf.l.id, "10", u)).toMatchObject({ ok: false });
  const lf2 = (await detallePeriodo(f.r.periodoId))!.filas[0];
  expect([lf2.l.plus.toString(), lf2.aPagar.toString()]).toEqual(["1234.56", "5435"]); // 4500 + 1234,56 − 300 = 5434,56 → 5435
  expect((await pagarSueldos({ fecha: "2026-11-20", cuentaId: "", items: [{ lineaId: lf2.l.id, importe: "5435" }] }, u)).ok).toBe(true);
  // Otra final del mismo mes suma a la otra empleada sin quitar a Juan
  const f2 = await importar([ANA], "final ana.xlsx", { tipo: "FINAL" });
  if (!f2.r.ok) throw new Error(f2.r.error);
  expect(f2.r.periodoId).toBe(f.r.periodoId);
  expect((await detallePeriodo(f.r.periodoId))!.filas.map((x) => x.l.empleado.nombre).sort()).toEqual(["GOMEZ ANA", "PEREZ JUAN"]);
});

it("FB-485: borrar la liquidación final vuelve a dar de alta", async () => {
  const f = await importar([JUAN], "final.xlsx", { tipo: "FINAL" });
  if (!f.r.ok) throw new Error(f.r.error);
  expect((await prisma.empleado.findFirstOrThrow()).activo).toBe(false);
  expect((await borrarPeriodoSueldo(f.r.periodoId, u)).ok).toBe(true);
  expect(await prisma.empleado.findFirstOrThrow()).toMatchObject({ activo: true });
});
