// FB-479: un renglón sin nada que pagar (ej. Solo Plus con el Plus en 0) no figura como «Pagado».
import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { adminId, limpiar } from "./helpers";
import { confirmarImportacionSueldos, prepararImportacionSueldos } from "@/lib/sueldos/importar";
import { cargarPlus, crearEmpleadoFijo, detallePeriodo } from "@/lib/sueldos/sueldos";

const ENC = ["Legajo", "Nombre", "Fcha ing", "CUIL", "Gremio", "Categ", "Remunerativo", "No Remun", "Retenciones", "Neto"];

it("FB-479: Solo Plus sin Plus cargado: «Sin importe»; con el Plus: pendiente", async () => {
  await limpiar(); const u = await adminId();
  const rs = (await prisma.razonSocial.upsert({ where: { nombre: "Campo Fértil SRL" }, update: { activo: true }, create: { nombre: "Campo Fértil SRL" } })).id;
  expect((await crearEmpleadoFijo({ razonSocialId: String(rs), nombre: "LEMA ANDREA", cuil: "27111111117", area: "ADMINISTRACION", sueldoFijo: "", cobraPlus: true, soloPlus: true }, u)).ok).toBe(true);
  const pv = await prepararImportacionSueldos([ENC, ["1", "PEREZ JUAN", "24-May-16", "20123456786", "ETA", "X", "1000", "0", "-100", "900"]], { archivo: "Resumen_CF_12-2026.xlsx" });
  expect((await confirmarImportacionSueldos({ razonSocialId: rs, periodo: pv.periodo!, tipo: pv.tipo, archivo: pv.archivo, filas: pv.filas }, u)).ok).toBe(true);
  const per = await prisma.periodoSueldo.findFirstOrThrow({ where: { razonSocialId: rs } });
  const fila = async () => (await detallePeriodo(per.id))!.filas.find((x) => x.l.empleado.nombre === "LEMA ANDREA")!;
  expect((await fila()).estado).toBe("SIN_IMPORTE");
  expect((await cargarPlus((await fila()).l.id, "1250000", u)).ok).toBe(true);
  expect(await fila()).toMatchObject({ estado: "PENDIENTE" });
  expect((await fila()).aPagar.toString()).toBe("1250000");
});
