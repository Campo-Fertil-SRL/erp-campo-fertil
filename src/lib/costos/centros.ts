// Centros de costo configurables. El código se guarda en órdenes de compra, facturas de proveedores y gastos de caja.
import { prisma } from "../db";

export const AREAS_COSTO: Record<string, string> = { TRANSPORTE: "Transporte", FLOTA: "Flota", AGRICULTURA: "Agricultura", ADMINISTRACION: "Administración / estructura", OTRO: "Otro" };

export async function centrosCosto(soloActivos = true) {
  const cs = await prisma.centroCosto.findMany({ where: soloActivos ? { activo: true } : {}, orderBy: { nombre: "asc" } });
  return cs.map((c) => ({ valor: c.codigo, etiqueta: c.nombre, area: c.area }));
}

export async function existeCentroCosto(codigo: string) {
  return !!(await prisma.centroCosto.findFirst({ where: { codigo, activo: true } }));
}

/** Nombre visible de un centro (si no existe, el código tal cual). */
export async function nombreCentro(codigo: string | null | undefined) {
  if (!codigo) return "—";
  return (await prisma.centroCosto.findUnique({ where: { codigo } }))?.nombre ?? codigo;
}
