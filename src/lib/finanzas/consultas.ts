import { prisma } from "../db";
import { TIPOS_CUENTA } from "./calculos";
import { whereCuentas, type ConCuentas } from "./accesoCuentas";

/** Cajas y bancos activos para los selectores de medios (FB-319: solo las que el usuario tiene habilitadas). */
export async function opcionesCuentas(u?: ConCuentas) {
  const cuentas = await prisma.cuentaTesoreria.findMany({ where: { activo: true, ...whereCuentas(u) }, orderBy: [{ tipo: "asc" }, { nombre: "asc" }] });
  return cuentas.map((c) => ({ valor: String(c.id), etiqueta: `${c.nombre} (${TIPOS_CUENTA[c.tipo]?.toLowerCase() ?? c.tipo})` }));
}
