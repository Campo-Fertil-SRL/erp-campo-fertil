import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { confirmarImportacionAdelantos, prepararImportacionAdelantos } from "@/lib/choferes/importarAdelantos";
import { extractoChofer } from "@/lib/choferes/cuentaCorriente";
import { limpiar, adminId } from "./helpers";

describe("FB-074: importación de adelantos a choferes", () => {
  let actor = 0;
  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    await prisma.chofer.create({ data: { apellido: "Echaniz", nombre: "Mauricio", dni: "34569876" } });
    await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456" } });
  });

  const planilla = [
    "ADELANTOS 2026",
    "Fecha;Chofer;Importe;Concepto",
    "08/07/2026;Echaniz Mauricio;$ 100.000;RECARGA TARJETA BAMBA",
    "14/07/2026;ECHANIZ;50000;RECARGA TARJETA BAMBA",
    "06/08/2026;Gomez Raul;1.723.810,84;Recibo Sueldo",
    "06/08/2026;Gomez Raul;1.723.810,84;Recibo Sueldo", // repetido en el archivo
    "10/08/2026;Perez;1000;Algo", // chofer inexistente
    "11/08/2026;Gomez;;Sin importe",
    ";;3.000.000;TOTAL",
  ].join("\n");

  it("vista previa: valida cada fila, reconoce importes con formato y marca repetidos; el total no cuenta", async () => {
    const p = await prepararImportacionAdelantos(leerCsv(planilla));
    expect(p.filas).toHaveLength(6);
    expect(p.filas.map((f) => f.errores.length > 0)).toEqual([false, false, false, true, true, true]);
    expect(p.filas[0]).toMatchObject({ fecha: "2026-07-08", importe: "100000", choferNombre: "Echaniz, Mauricio" });
    expect(p.filas[2].importe).toBe("1723810.84");
    expect(p.filas[3].errores[0]).toMatch(/repetido/);
    expect(p.filas[4].errores[0]).toMatch(/no se encontró el chofer/);
    expect(p.filas[5].errores[0]).toMatch(/falta el importe/);
    expect(p.total).toBe("1873810.84");
  });

  it("confirma en orden de fecha, quedan en la cuenta corriente y no se duplican al reimportar", async () => {
    const p = await prepararImportacionAdelantos(leerCsv(planilla));
    const ok = p.filas.filter((f) => !f.errores.length);
    const r = await confirmarImportacionAdelantos(ok, actor);
    expect(r).toMatchObject({ ok: true, r: { adelantos: 3, total: "1873810.84", choferes: 2, desde: "2026-07-08", hasta: "2026-08-06" } });
    const ade = await prisma.adelantoChofer.findMany({ orderBy: { numero: "asc" } });
    expect(ade.map((a) => [a.numero, a.fecha.toISOString().slice(0, 10), a.concepto])).toEqual([[1, "2026-07-08", "RECARGA TARJETA BAMBA"], [2, "2026-07-14", "RECARGA TARJETA BAMBA"], [3, "2026-08-06", "Recibo Sueldo"]]);
    const ech = await prisma.chofer.findFirstOrThrow({ where: { apellido: "Echaniz" } });
    const cc = await extractoChofer(ech.id);
    expect(cc.saldo.toString()).toBe("-150000");
    expect(cc.movimientos.map((m) => m.descripcion)).toEqual(["RECARGA TARJETA BAMBA", "RECARGA TARJETA BAMBA"]);
    const otra = await confirmarImportacionAdelantos(ok, actor);
    expect(otra.ok).toBe(false);
    expect(await prisma.adelantoChofer.count()).toBe(3);
  });
});
