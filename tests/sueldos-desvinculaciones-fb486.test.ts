// FB-486: al subir el mensual se marcan las desvinculaciones: no entran en el mes y quedan en «NOV26 LF», pendiente.
import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { crearAdelantoSueldo, crearEmpleadoFijo, detallePeriodo } from "@/lib/sueldos/sueldos";
import { etiquetaLiquidacion } from "@/lib/sueldos/tipos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const JUAN = ["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "1000", "0", "-100", "900"];
const ANA = ["2", "GOMEZ ANA", "24-May-16", "27111111117", "COM", "X", "2000", "0", "-200", "1800"];

it("FB-486: los desvinculados no entran en el mes, quedan de baja y en la LF; después se importa su liquidación final", async () => {
  await limpiar(); const u = await adminId();
  const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  // Un sueldo fijo (no viene en el archivo) que también se va
  const fijo = await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "SOSA LUIS", cuil: "20111111112", area: "ADMINISTRACION", sueldoFijo: "500000", cobraPlus: false }, u);
  if (!fijo.ok) throw new Error(fijo.error);
  const pv = await prepararImportacionSueldos([ENC, JUAN, ANA], { archivo: "Resumen_CF_11-2026.xlsx" });
  expect(pv.otrosActivos.map((e) => e.nombre)).toEqual(["SOSA LUIS"]);
  const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas: pv.filas, desvinculados: [{ cuil: "20123456786" }, { empleadoId: fijo.id }] }, u);
  if (!r.ok) throw new Error(r.error);
  expect(r.desvinculados).toBe(2);
  // El mes: solo Ana (Juan y el fijo no entran)
  expect((await detallePeriodo(r.periodoId))!.filas.map((f) => f.l.empleado.nombre)).toEqual(["GOMEZ ANA"]);
  // Quedan de baja
  const emps = await prisma.empleado.findMany({ orderBy: { nombre: "asc" } });
  expect(emps.map((e) => [e.nombre, e.activo])).toEqual([["GOMEZ ANA", true], ["PEREZ JUAN", false], ["SOSA LUIS", false]]);
  // La LF del mes, pendiente (sin recibo, en 0)
  const lf = (await detallePeriodo(r.lfId!))!;
  expect(etiquetaLiquidacion(lf.per)).toBe("NOV26 LF");
  expect(lf.filas.map((f) => [f.l.empleado.nombre, f.l.sinRecibo, f.l.neto.toString(), f.estado]).sort()).toEqual([["PEREZ JUAN", true, "0", "SIN_IMPORTE"], ["SOSA LUIS", true, "0", "SIN_IMPORTE"]]);
  expect(r.importados).toBe(1);
  // Volver a subir el mismo archivo del mes no vuelve a meter a Juan (ya está en la LF)
  const pv2 = await prepararImportacionSueldos([ENC, JUAN, ANA], { archivo: "Resumen_CF_11-2026.xlsx" });
  expect([pv2.otrosActivos, pv2.enLf]).toEqual([[], ["20123456786"]]);
  const r2 = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv2.periodo!, tipo: pv2.tipo, archivo: pv2.archivo, filas: pv2.filas }, u);
  if (!r2.ok) throw new Error(r2.error);
  expect([r2.importados, (await detallePeriodo(r.periodoId))!.filas.map((f) => f.l.empleado.nombre)]).toEqual([1, ["GOMEZ ANA"]]);
  // La liquidación final del contador de Juan: se completa su renglón
  const juan = emps.find((e) => e.nombre === "PEREZ JUAN")!;
  const ad = await crearAdelantoSueldo({ empleadoId: String(juan.id), fecha: "2026-11-10", periodo: "2026-11", importe: "100", cuentaId: "" }, u);
  if (!ad.ok) throw new Error(ad.error);
  const pf = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "5000", "0", "-500", "4500"]], { archivo: "Resumen_CF_11-2026 LF.xlsx" });
  expect(pf.tipo).toBe("FINAL");
  const rf = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pf.periodo!, tipo: pf.tipo, archivo: pf.archivo, filas: pf.filas }, u);
  if (!rf.ok) throw new Error(rf.error);
  expect(rf.periodoId).toBe(r.lfId);
  const lf2 = (await detallePeriodo(r.lfId!))!;
  const lj = lf2.filas.find((f) => f.l.empleadoId === juan.id)!;
  expect([lj.l.sinRecibo, lj.l.neto.toString(), lj.adelantos.toString(), lj.aPagar.toString(), lj.estado]).toEqual([false, "4500", "100", "4400", "PENDIENTE"]);
  expect(lf2.filas.find((f) => f.l.empleadoId === fijo.id)!.l.sinRecibo).toBe(true); // el otro sigue pendiente
});
