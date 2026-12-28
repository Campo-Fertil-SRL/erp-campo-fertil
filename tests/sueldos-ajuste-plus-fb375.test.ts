// FB-375: ajuste del Plus: se suma al Plus del mes; el mes siguiente parte de Plus + ajuste × (1 + %) y el ajuste vuelve a 0.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarAjustePlus, cargarPlus, detallePeriodo, guardarConvenioPlus, guardarPorcentajes, pagarSueldos, recalcularPlus } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco } from "@/lib/sueldos/archivoBanco";
import { cargarPlusMes } from "@/lib/sueldos/plusCbu";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];
const A = "20123456786";

describe("FB-375: ajuste del Plus", () => {
  let u = 0, rs = 0;
  beforeEach(async () => {
    await limpiar(); u = await adminId();
    rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  });
  const importar = async (periodo: string) => {
    const pv = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", A, "ETA", "X", "1000", "0", "-100", "900"]], { archivo: `Resumen_CF_${periodo.slice(5)}-${periodo.slice(0, 4)}.xlsx` });
    const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo, archivo: pv.archivo, filas: pv.filas }, u);
    if (!r.ok) throw new Error(r.error);
    return r.periodoId;
  };

  it("se suma a lo que cobra, va al archivo del Plus y el mes siguiente parte de Plus + ajuste", async () => {
    await guardarConvenioPlus({ nombre: "ETA" }, u);
    const eta = await prisma.convenioPlus.findFirstOrThrow();
    const oct = await importar("2026-10");
    await prisma.empleado.updateMany({ data: { convenioPlusId: eta.id, cbu: "0110012345678901234567" } });
    await guardarPorcentajes("2026-11", { [eta.id]: "10" }, u);
    let l = (await detallePeriodo(oct))!.filas[0];
    expect((await cargarPlus(l.l.id, "100000", u)).ok).toBe(true);
    expect((await cargarAjustePlus(l.l.id, "5.000", u)).ok).toBe(true);
    expect(await cargarAjustePlus(l.l.id, "-200000", u)).toMatchObject({ ok: false });
    l = (await detallePeriodo(oct))!.filas[0];
    expect([l.aPagar.toString(), (await detallePeriodo(oct))!.totales.plus.toString()]).toEqual(["105900", "105000"]);
    expect(armarArchivoBanco([l], "2026-10", "plus").renglones[0][1]).toBe("105.000,00");
    // Noviembre: (100.000 + 5.000) × 1,10 = 115.500; el ajuste arranca en 0
    const nov = await importar("2026-11");
    let n = (await detallePeriodo(nov))!.filas[0].l;
    expect([n.plus.toString(), n.plusAnterior?.toString(), n.ajustePlus.toString()]).toEqual(["115500", "105000", "0"]);
    // Si se cambia el ajuste de octubre después, noviembre se recalcula
    expect((await cargarAjustePlus(l.l.id, "10000", u)).ok).toBe(true);
    n = (await detallePeriodo(nov))!.filas[0].l;
    expect(n.plus.toString()).toBe("121000");
  });

  it("FB-449: el % del mes a los vendedores solo si se marca que también les llega", async () => {
    await guardarConvenioPlus({ nombre: "COM" }, u);
    const com = await prisma.convenioPlus.findFirstOrThrow();
    const oct = await importar("2026-10");
    await prisma.empleado.updateMany({ data: { convenioPlusId: com.id, esVendedor: true } });
    const l = (await detallePeriodo(oct))!.filas[0];
    expect((await cargarPlus(l.l.id, "100000", u)).ok).toBe(true);
    // Noviembre: 10 % pero no a los vendedores → el Plus queda igual
    await guardarPorcentajes("2026-11", { [com.id]: "10" }, u, { [com.id]: false });
    expect((await prisma.porcentajeConvenio.findFirstOrThrow()).aplicaVendedores).toBe(false);
    const nov = await importar("2026-11");
    expect((await detallePeriodo(nov))!.filas[0].l.plus.toString()).toBe("100000");
    // Diciembre: 10 % también a los vendedores → 110.000; sin la pregunta (no se manda), se aplica
    await guardarPorcentajes("2026-12", { [com.id]: "10" }, u);
    const dic = await importar("2026-12");
    expect((await detallePeriodo(dic))!.filas[0].l.plus.toString()).toBe("110000");
  });

  it("FB-488: al cambiar el % de un mes ya importado, el Plus de ese mes y de los siguientes se recalcula solo", async () => {
    await guardarConvenioPlus({ nombre: "COM" }, u);
    const com = await prisma.convenioPlus.findFirstOrThrow();
    const oct = await importar("2026-10");
    await prisma.empleado.updateMany({ data: { convenioPlusId: com.id, esVendedor: true } });
    expect((await cargarPlus((await detallePeriodo(oct))!.filas[0].l.id, "100000", u)).ok).toBe(true);
    await guardarPorcentajes("2026-11", { [com.id]: "10" }, u, { [com.id]: true });
    const nov = await importar("2026-11");
    const dic = await importar("2026-12");
    expect([(await detallePeriodo(nov))!.filas[0].l.plus.toString(), (await detallePeriodo(dic))!.filas[0].l.plus.toString()]).toEqual(["110000", "110000"]);
    // Se vuelve a cargar noviembre sin el tilde de vendedores: noviembre y diciembre se actualizan solos
    expect(await guardarPorcentajes("2026-11", { [com.id]: "10" }, u, { [com.id]: false })).toEqual({ ok: true, recalculados: 2, manuales: 0, cerrados: 0 });
    expect([(await detallePeriodo(nov))!.filas[0].l.plus.toString(), (await detallePeriodo(dic))!.filas[0].l.plus.toString()]).toEqual(["100000", "100000"]);
  });

  it("FB-489: lo ya pagado por completo (cerrado) no se modifica al cambiar los % ni al recalcular", async () => {
    await guardarConvenioPlus({ nombre: "COM" }, u);
    const com = await prisma.convenioPlus.findFirstOrThrow();
    const oct = await importar("2026-10");
    await prisma.empleado.updateMany({ data: { convenioPlusId: com.id } });
    expect((await cargarPlus((await detallePeriodo(oct))!.filas[0].l.id, "100000", u)).ok).toBe(true);
    await guardarPorcentajes("2026-11", { [com.id]: "10" }, u);
    const nov = await importar("2026-11");
    const dic = await importar("2026-12");
    const ln = (await detallePeriodo(nov))!.filas[0];
    expect(ln.aPagar.toString()).toBe("110900");
    expect((await pagarSueldos({ fecha: "2026-11-30", cuentaId: "", items: [{ lineaId: ln.l.id, importe: "110900" }] }, u)).ok).toBe(true);
    // Noviembre está pagado: cambiar su % no lo toca, pero diciembre (abierto) sí se recalcula
    await guardarPorcentajes("2026-12", { [com.id]: "5" }, u);
    expect(await guardarPorcentajes("2026-11", { [com.id]: "20" }, u)).toEqual({ ok: true, recalculados: 1, manuales: 0, cerrados: 1 });
    expect([(await detallePeriodo(nov))!.filas[0].l.plus.toString(), (await detallePeriodo(dic))!.filas[0].l.plus.toString()]).toEqual(["110000", "115500"]);
    expect(await recalcularPlus(nov, true, u)).toMatchObject({ ok: false, error: expect.stringMatching(/cerrado/) });
  });

  it("FB-450: el Plus de un mes a mano, sin planilla (base si el mes no está importado; si está, en su renglón)", async () => {
    await guardarConvenioPlus({ nombre: "ETA" }, u);
    const eta = await prisma.convenioPlus.findFirstOrThrow();
    const nov = await importar("2026-11");
    await prisma.empleado.updateMany({ data: { convenioPlusId: eta.id } });
    const emp = await prisma.empleado.findFirstOrThrow();
    await guardarPorcentajes("2026-11", { [eta.id]: "10" }, u);
    // Octubre no está importado: queda como base y noviembre se recalcula: 200.000 × 1,10
    expect(await cargarPlusMes(emp.id, "2026-10", "200.000", u)).toEqual({ ok: true, recalculados: 1 });
    expect(await prisma.empleado.findUniqueOrThrow({ where: { id: emp.id } })).toMatchObject({ plusBasePeriodo: "2026-10" });
    expect((await detallePeriodo(nov))!.filas[0].l.plus.toString()).toBe("220000");
    // Noviembre está importado: va a su renglón, como cargado a mano
    expect(await cargarPlusMes(emp.id, "2026-11", "230000", u)).toMatchObject({ ok: true });
    expect((await detallePeriodo(nov))!.filas[0].l).toMatchObject({ plusManual: true });
    expect((await detallePeriodo(nov))!.filas[0].l.plus.toString()).toBe("230000");
    expect(await cargarPlusMes(emp.id, "2026-10", "-5", u)).toMatchObject({ ok: false });
  });
});
