// Ficha incompleta de tractores y acoplados: se puede guardar igual, pero se avisa qué falta
// (en el listado, en la ficha y en el Dashboard) para completarla después de subir todos los equipos.
import { prisma } from "../db";

const DOCS_VEHICULO = ["Seguro", "VTV / RTO"];

/** Datos faltantes por equipo (solo tractores y acoplados activos). */
export async function fichasIncompletas(ids?: number[]): Promise<Map<number, string[]>> {
  const equipos = await prisma.equipo.findMany({
    where: { activo: true, categoria: { in: ["CAMION", "ACOPLADO"] }, ...(ids ? { id: { in: ids } } : {}) },
    include: {
      unidadesCamion: { where: { activo: true } },
      unidadesAcoplado: { where: { activo: true } },
      documentos: { where: { activo: true }, include: { tipoDocumento: true } },
    },
  });
  const res = new Map<number, string[]>();
  for (const e of equipos) {
    const faltan: string[] = [];
    const unidades = e.categoria === "CAMION" ? e.unidadesCamion : e.unidadesAcoplado;
    if (e.categoria === "CAMION") {
      if (!e.choferHabitualId && !unidades.some((u) => u.choferId)) faltan.push("chofer habitual");
      if (e.kilometros == null) faltan.push("kilómetros");
    }
    if (!unidades.length) faltan.push(e.categoria === "CAMION" ? "armar el equipo con su acoplado" : "asignarlo a un equipo (tractor)");
    for (const d of DOCS_VEHICULO) if (!e.documentos.some((x) => x.tipoDocumento.nombre === d)) faltan.push(d);
    if (faltan.length) res.set(e.id, faltan);
  }
  return res;
}
