/** Filtros del listado de viajes (pantalla y CSV). FB-206: además de los de siempre, producto, origen, destino, fletero, tipo e ingreso en planta. */
export const FILTROS_VIAJES: Record<string, string[]> = {
  estado: ["estado"], unidad: ["unidad"], chofer: ["chofer"], cliente: ["cliente"], fecha: ["desde", "hasta"],
  producto: ["producto"], origen: ["origen"], destino: ["destino"], fletero: ["fletero"], tipo: ["tipo"], planta: ["planta"],
};
export const FILTROS_VIAJES_DEFECTO = ["estado", "unidad", "chofer", "cliente", "fecha"];

export function whereViajes(sp: Record<string, string | undefined>, sinAnulados = false) {
  const where: Record<string, unknown> = {};
  if (sp.estado === "activos") where.estado = { in: ["PENDIENTE", "ASIGNADO", "CARGANDO", "EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO"] };
  else if (sp.estado) where.estado = sp.estado;
  if (sinAnulados && !sp.estado) where.estado = { not: "CANCELADO" };
  const ids: [string, string][] = [["unidad", "unidadId"], ["chofer", "choferId"], ["cliente", "clienteId"], ["producto", "productoId"], ["origen", "origenId"], ["destino", "destinoId"], ["fletero", "transportistaId"]];
  for (const [k, c] of ids) if (sp[k] && Number.isInteger(Number(sp[k]))) where[c] = Number(sp[k]);
  if (sp.tipo === "PROPIO" || sp.tipo === "CONTRATADO") where.tipoTransporte = sp.tipo;
  if (sp.planta === "si" || sp.planta === "no") where.vaAPlanta = sp.planta === "si";
  if (sp.desde || sp.hasta) where.fecha = { ...(sp.desde ? { gte: new Date(`${sp.desde}T00:00:00Z`) } : {}), ...(sp.hasta ? { lte: new Date(`${sp.hasta}T00:00:00Z`) } : {}) };
  // Buscar por N° de viaje o por CTG / N° de remito
  const q = sp.q?.trim();
  if (q) where.OR = [...(/^\D*\d{1,9}$/.test(q) ? [{ numero: Number(q.replace(/\D/g, "")) }] : []), { cartaPorte: { contains: q, mode: "insensitive" } }];
  return where;
}
