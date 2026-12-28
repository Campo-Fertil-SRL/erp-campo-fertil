// FB-493: al importar el mes se ajusta la lista de a quiénes no se les aplica la variación del Plus (de entrada, los vendedores
// de los convenios cargados «sin los vendedores»): quitar a alguien le da el % del mes; agregar a otro se lo saca.
import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarPlus, detallePeriodo, guardarConvenioPlus, guardarPorcentajes } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const JUAN = ["1", "PEREZ JUAN", "24-May-16", "20123456786", "COM", "X", "1000", "0", "-100", "900"];
const ANA = ["2", "GOMEZ ANA", "24-May-16", "27111111117", "COM", "X", "2000", "0", "-200", "1800"];

it("FB-493: la lista «sin variación» del mes: de entrada los vendedores; se puede quitar y agregar", async () => {
  await limpiar(); const u = await adminId();
  const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  await guardarConvenioPlus({ nombre: "COM" }, u);
  const com = await prisma.convenioPlus.findFirstOrThrow();
  const importar = async (periodo: string, sinVariacion?: { cuil?: string; empleadoId?: number }[]) => {
    const pv = await prepararImportacionSueldos([ENC, JUAN, ANA], { archivo: `Resumen_CF_${periodo.slice(5)}-2026.xlsx` });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo, archivo: pv.archivo, filas: pv.filas, sinVariacion }, u);
    if (!r.ok) throw new Error(r.error);
    return { pv, id: r.periodoId };
  };
  const oct = (await importar("2026-10")).id;
  await prisma.empleado.updateMany({ data: { convenioPlusId: com.id } });
  await prisma.empleado.updateMany({ where: { nombre: "PEREZ JUAN" }, data: { esVendedor: true } });
  for (const f of (await detallePeriodo(oct))!.filas) expect((await cargarPlus(f.l.id, "100000", u)).ok).toBe(true);
  // Noviembre: 10 % «sin los vendedores»
  await guardarPorcentajes("2026-11", { [com.id]: "10" }, u, { [com.id]: false });
  const juan = await prisma.empleado.findFirstOrThrow({ where: { nombre: "PEREZ JUAN" } });
  const pv = await prepararImportacionSueldos([ENC, JUAN, ANA], { archivo: "Resumen_CF_11-2026.xlsx" });
  expect(pv.sinVariacion).toEqual([juan.id]); // de entrada, el vendedor
  // Se quita a Juan (recibe el 10 %) y se agrega a Ana (no lo recibe)
  const nov = (await importar("2026-11", [{ cuil: ANA[3] }])).id;
  const plus = async () => Object.fromEntries((await detallePeriodo(nov))!.filas.map((f) => [f.l.empleado.nombre, [f.l.plus.toString(), f.l.sinVariacion]]));
  expect(await plus()).toEqual({ "PEREZ JUAN": ["110000", false], "GOMEZ ANA": ["100000", true] });
  // Lo elegido se mantiene al cambiar después los % del mes
  await guardarPorcentajes("2026-11", { [com.id]: "20" }, u, { [com.id]: false });
  expect(await plus()).toEqual({ "PEREZ JUAN": ["120000", false], "GOMEZ ANA": ["100000", true] });
  // Al volver a subir el mes, la lista arranca con lo elegido; si se deja como venía la regla, no se guarda nada aparte
  expect((await prepararImportacionSueldos([ENC, JUAN, ANA], { archivo: "Resumen_CF_11-2026.xlsx" })).sinVariacion).toEqual([(await prisma.empleado.findFirstOrThrow({ where: { nombre: "GOMEZ ANA" } })).id]);
  await importar("2026-11", [{ empleadoId: juan.id }]);
  expect(await plus()).toEqual({ "PEREZ JUAN": ["100000", null], "GOMEZ ANA": ["120000", null] });
});
