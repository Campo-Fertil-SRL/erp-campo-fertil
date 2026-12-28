// FB-478: SAC del Plus: en el SAC aparte, la mitad del Plus del mes (con su ajuste); el mes siguiente no lo considera.
// FB-490: si el mes todavía no está importado, la mitad del último Plus calculado.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarAjustePlus, cargarPlus, detallePeriodo, recalcularPlus } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786", B = "27111111117";
const fila = (leg: string, nom: string, cuil: string, gre: string, rem: number, nor: number, ret: number) => [leg, nom, "24-May-16", cuil, gre, "X", String(rem), String(nor), String(ret), String(Math.round((rem + nor + ret) * 100) / 100)];

describe("FB-478: SAC del Plus", () => {
  let u = 0, rs = 0;
  const importar = async (m: string[][], archivo: string) => {
    const pv = await prepararImportacionSueldos(m, { archivo });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    return (await prisma.periodoSueldo.findFirstOrThrow({ where: { razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo } })).id;
  };
  const plusDe = async (periodoId: number) => Object.fromEntries((await detallePeriodo(periodoId))!.filas.map((f) => [f.l.empleado.nombre, f.l.plus.toString()]));
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  });

  it("toma la mitad del Plus del mes (con su ajuste), sigue los cambios del mes, se puede cambiar a mano y no entra en el mes siguiente", async () => {
    const dic = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100), fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400)], "Resumen_CF_12-2026.xlsx");
    const lin = async (per: number, nom: string) => (await detallePeriodo(per))!.filas.find((f) => f.l.empleado.nombre === nom)!.l;
    expect((await cargarPlus((await lin(dic, "PEREZ JUAN")).id, "50001", u)).ok).toBe(true);
    expect((await cargarPlus((await lin(dic, "GOMEZ ANA")).id, "30000", u)).ok).toBe(true);
    // El SAC solo trae el recibo de Juan; Ana cobra Plus en el mes: entra con neto 0 y la mitad de su Plus
    const sac = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 500, 0, -50)], "Resumen_CF_12-2026 SAC.xlsx");
    expect(await plusDe(sac)).toEqual({ "PEREZ JUAN": "25000.5", "GOMEZ ANA": "15000" }); // 50001 / 2, con centavos (FB-480: se redondea el total)
    expect((await lin(sac, "GOMEZ ANA"))).toMatchObject({ sinRecibo: true });
    expect((await detallePeriodo(sac))!.filas.find((f) => f.l.empleado.nombre === "GOMEZ ANA")!.aPagar.toString()).toBe("15000");
    // Si cambia el Plus del mes (o su ajuste), el SAC lo sigue
    expect((await cargarAjustePlus((await lin(dic, "PEREZ JUAN")).id, "9999", u)).ok).toBe(true);
    expect((await plusDe(sac))["PEREZ JUAN"]).toBe("30000");
    // A mano en el SAC: se respeta, salvo que se recalcule con «también los cargados a mano»
    expect((await cargarPlus((await lin(sac, "GOMEZ ANA")).id, "12000", u)).ok).toBe(true);
    expect((await cargarPlus((await lin(dic, "GOMEZ ANA")).id, "40000", u)).ok).toBe(true);
    expect((await plusDe(sac))["GOMEZ ANA"]).toBe("12000");
    await recalcularPlus(sac, true, u);
    expect((await plusDe(sac))["GOMEZ ANA"]).toBe("20000");
    // Volver a importar el SAC no borra a Ana (solo Plus)
    await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 600, 0, -60)], "Resumen_CF_12-2026 SAC.xlsx");
    expect(await plusDe(sac)).toEqual({ "PEREZ JUAN": "30000", "GOMEZ ANA": "20000" });
    // El mes siguiente parte del Plus del recibo mensual (más su ajuste), nunca del SAC del Plus
    const ene = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100), fila("2", "GOMEZ ANA", B, "COM", 2000, 0, -400)], "Resumen_CF_01-2027.xlsx");
    expect(await plusDe(ene)).toEqual({ "PEREZ JUAN": "60000", "GOMEZ ANA": "40000" }); // 50001 + 9999 y 40000, con 0 % de convenio
  });

  it("FB-490: si el mes todavía no está importado, el SAC toma el último Plus calculado", async () => {
    const nov = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100)], "Resumen_CF_11-2026.xlsx");
    const lin = async (per: number) => (await detallePeriodo(per))!.filas[0].l;
    expect((await cargarPlus((await lin(nov)).id, "40000", u)).ok).toBe(true);
    // Diciembre todavía no está: el SAC de diciembre toma la mitad del Plus de noviembre
    const sac = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 500, 0, -50)], "Resumen_CF_12-2026 SAC.xlsx");
    expect(await plusDe(sac)).toEqual({ "PEREZ JUAN": "20000" });
    // Si cambia el Plus de noviembre, el SAC lo sigue
    expect((await cargarPlus((await lin(nov)).id, "50000", u)).ok).toBe(true);
    expect(await plusDe(sac)).toEqual({ "PEREZ JUAN": "25000" });
    // Al importar diciembre, toma el de diciembre (sin % cargado: igual al de noviembre más el ajuste)
    const dic = await importar([ENC, fila("1", "PEREZ JUAN", A, "ETA", 1000, 0, -100)], "Resumen_CF_12-2026.xlsx");
    expect((await cargarPlus((await lin(dic)).id, "60000", u)).ok).toBe(true);
    expect(await plusDe(sac)).toEqual({ "PEREZ JUAN": "30000" });
  });
});
