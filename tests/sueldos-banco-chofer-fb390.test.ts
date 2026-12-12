import { beforeEach, describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { armarArchivoBanco } from "../src/lib/sueldos/archivoBanco";
import { cargarMontoBanco, choferDeEmpleado } from "@/lib/sueldos/sueldos";
import { adminId, limpiar } from "./helpers";

describe("FB-390: importe del chofer en el archivo del banco", () => {
  it("el archivo del recibo usa el importe indicado (0 = no va); sin indicar, el neto", () => {
    const f = (nombre: string, neto: number, montoBanco: number | null) => ({ l: { neto, plus: 0, soloBanco: true, montoBanco, empleado: { nombre, legajo: "1", cbu: "0".repeat(22) } }, adelantos: new Decimal(0) });
    const r = armarArchivoBanco([f("A", 1000.4, null), f("B", 2000, 1500.6), f("C", 3000, 0)], "2026-11", "recibo");
    expect(r.renglones.map((x) => x[1])).toEqual(["1.000,00", "1.501,00"]);
    expect(Number(r.total)).toBe(2501);
  });

  describe("en la base", () => {
    let actor = 0;
    beforeEach(async () => { await limpiar(); actor = await adminId(); });
    it("se guarda solo para los choferes y vacío vuelve al neto", async () => {
      const rs = await prisma.razonSocial.findFirstOrThrow();
      const per = await prisma.periodoSueldo.create({ data: { razonSocialId: rs.id, periodo: "2026-11" } as never });
      const mk = (cuil: string, soloBanco: boolean) => prisma.empleado.create({ data: { razonSocialId: rs.id, cuil, nombre: `E ${cuil}`, area: "Transporte", esChofer: soloBanco } as never })
        .then((e) => prisma.sueldoEmpleado.create({ data: { periodoId: per.id, empleadoId: e.id, neto: "1000", remunerativo: "1000", noRemunerativo: "0", retenciones: "0", soloBanco } as never }));
      const ch = await mk("20111111112", true), otro = await mk("20222222223", false);
      expect(await cargarMontoBanco(ch.id, "1.500,50", actor)).toEqual({ ok: true });
      expect(Number((await prisma.sueldoEmpleado.findUniqueOrThrow({ where: { id: ch.id } })).montoBanco)).toBe(1500.5);
      expect(await cargarMontoBanco(ch.id, "", actor)).toEqual({ ok: true });
      expect((await prisma.sueldoEmpleado.findUniqueOrThrow({ where: { id: ch.id } })).montoBanco).toBeNull();
      expect(await cargarMontoBanco(otro.id, "100", actor)).toMatchObject({ ok: false });
      expect(await cargarMontoBanco(ch.id, "-5", actor)).toMatchObject({ ok: false });
    });
  });
});

describe("FB-389: chofer de un empleado por CUIL, DNI o nombre", () => {
  const ch = [
    { id: 1, cuil: null, dni: "25.123.456", nombre: "Eduardo", apellido: "Albornoz" },
    { id: 2, cuil: "20-30111222-3", dni: "30111222", nombre: "Ricardo Ángel", apellido: "Villa" },
    { id: 3, cuil: null, dni: "99", nombre: "Juan Miguel", apellido: "Gorosito" },
  ];
  it("CUIL, después DNI, después apellido y nombre", () => {
    expect(choferDeEmpleado(ch, { cuil: "20-30111222-3", nombre: "X" })?.id).toBe(2);
    expect(choferDeEmpleado(ch, { cuil: "20251234569", nombre: "X" })?.id).toBe(1);
    expect(choferDeEmpleado(ch, { cuil: "20000000001", nombre: "GOROSITO JUAN MIGUEL" })?.id).toBe(3);
    expect(choferDeEmpleado(ch, { cuil: "20000000001", nombre: "PEREZ JUAN" })).toBeUndefined();
  });
});
