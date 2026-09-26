import { prisma } from "../db";
import { TIPOS_CUENTA } from "./calculos";

/** Cajas y bancos activos para los selectores de medios. */
export async function opcionesCuentas() {
  const cuentas = await prisma.cuentaTesoreria.findMany({ where: { activo: true }, orderBy: [{ tipo: "asc" }, { nombre: "asc" }] });
  return cuentas.map((c) => ({ valor: String(c.id), etiqueta: `${c.nombre} (${TIPOS_CUENTA[c.tipo]?.toLowerCase() ?? c.tipo})` }));
}
