// FB-481: los choferes entran en el pago (parcial o total): se suman al total, van al archivo del recibo y quedan pagados.
import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarMontoBanco, detallePeriodo, pagarSueldos } from "@/lib/sueldos/sueldos";
import { importeArchivo } from "@/lib/sueldos/archivoBanco";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];

it("FB-481: el chofer se paga con los demás y no queda para el próximo archivo", async () => {
  await limpiar(); const u = await adminId();
  const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  const pv = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "1000", "0", "-100", "900"], ["2", "SOSA LUIS", "24-May-16", "20111111112", "TRA", "CHOFER", "3000", "0", "-500", "2500"]], { archivo: "Resumen_CF_11-2026.xlsx" });
  const filas = pv.filas.map((f) => (f.nombre === "SOSA LUIS" ? { ...f, esChofer: true, area: "TRANSPORTE" } : f));
  const r = await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas }, u);
  if (!r.ok) throw new Error(r.error);
  const det = async () => (await detallePeriodo(r.periodoId))!;
  const ch = (await det()).filas.find((f) => f.l.empleado.nombre === "SOSA LUIS")!;
  expect(ch.l.soloBanco).toBe(true);
  expect([ch.aPagar.toString(), ch.estado, (await det()).totales.aPagar.toString()]).toEqual(["2500", "PENDIENTE", "3400"]);
  // Pago parcial de los dos (recibo): el chofer queda registrado y el resto queda pendiente
  const p = await pagarSueldos({ fecha: "2026-12-05", cuentaId: "", sobre: "RECIBO", items: [{ lineaId: ch.l.id, importe: "1000" }, { lineaId: (await det()).filas.find((f) => f.l.empleado.nombre === "PEREZ JUAN")!.l.id, importe: "900" }] }, u);
  if (!p.ok) throw new Error(p.error);
  expect(Number((await prisma.pagoSueldo.findUniqueOrThrow({ where: { id: p.id } })).total)).toBe(1900);
  let c = (await det()).filas.find((f) => f.l.empleado.nombre === "SOSA LUIS")!;
  expect([c.pagado.toString(), c.saldo.toString(), c.estado, importeArchivo(c, "recibo").toString()]).toEqual(["1000", "1500", "PARCIAL", "1500"]);
  // El importe al banco a mano: no puede quedar menos de lo pagado
  expect(await cargarMontoBanco(ch.l.id, "800", u)).toMatchObject({ ok: false, error: expect.stringMatching(/supera/) });
  expect((await cargarMontoBanco(ch.l.id, "2000", u)).ok).toBe(true);
  expect((await pagarSueldos({ fecha: "2026-12-06", cuentaId: "", items: [{ lineaId: ch.l.id, importe: "1000" }] }, u)).ok).toBe(true);
  c = (await det()).filas.find((f) => f.l.empleado.nombre === "SOSA LUIS")!;
  expect([c.saldo.toString(), c.estado, importeArchivo(c, "recibo").toString(), (await det()).totales.saldo.toString()]).toEqual(["0", "PAGADO", "0", "0"]);
});
