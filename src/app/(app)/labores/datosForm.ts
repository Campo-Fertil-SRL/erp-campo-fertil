import { prisma } from "@/lib/db";
import { lotesPorArticulo } from "@/lib/agro/stock";

// FB-328: datos del artículo para la carga manual de un insumo (grupo de la labor, unidad escrita y valor de lista)
const CAT_MANUAL: Record<string, string> = { SEMILLA: "SEMILLA", FERTILIZANTE: "FERTILIZANTE", HERBICIDA: "HERBICIDA", FUNGICIDA: "HERBICIDA", INSECTICIDA: "HERBICIDA", COADYUVANTE: "HERBICIDA", INOCULANTE: "OTRO", OTRO: "OTRO" };
const UNI_MANUAL: Record<string, string> = { KG: "kg", L: "l", BOLSA: "bolsa", UNIDAD: "unidad", TN: "t" };

/** Listas del formulario de labores (alta y corrección — FB-343). */
export async function datosFormLabor() {
  const [campanias, campos, lotes, siembras, tipos, equipos, contratistas, insumos, depositos, stock, divisas, lotesStock] = await Promise.all([
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" }, include: { cultivo: { select: { nombre: true } } } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { lotes: { where: { activo: true }, select: { superficie: true } } } }),
    prisma.lote.findMany({ where: { activo: true }, include: { campo: true }, orderBy: [{ campoId: "asc" }, { nombre: "asc" }] }),
    prisma.siembra.findMany({ where: { activo: true }, include: { cultivo: true, lote: { select: { nombre: true, campoId: true } } }, orderBy: { nombre: "asc" } }),
    prisma.tipoLabor.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.equipo.findMany({ where: { activo: true, categoria: "OTRO" }, orderBy: { interno: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.articulo.findMany({ where: { activo: true, tipo: "INSUMO_AGRO" }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.stockArticulo.findMany(),
    // FB-272: dólar divisa venta de los últimos dos años (para proponer la cotización del día)
    prisma.cotizacion.findMany({ where: { tipo: "DOLAR_DIVISA", fecha: { gte: new Date(Date.now() - 730 * 86400000) } }, orderBy: { fecha: "asc" }, select: { fecha: true, valor: true } }),
    lotesPorArticulo(),
  ]);
  // FB-367: último valor por ha de cada contratista (y por tipo de labor), para sugerirlo
  const previos = await prisma.labor.findMany({ where: { anulada: false, contratistaId: { not: null }, precioHa: { not: null } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { contratistaId: true, tipoLaborId: true, precioHa: true, monedaPrecio: true, fecha: true }, take: 3000 });
  const preciosContratista: Record<string, { precioHa: string; moneda: string; fecha: string }> = {};
  for (const l of previos) for (const k of [`${l.contratistaId}`, `${l.contratistaId}-${l.tipoLaborId}`]) preciosContratista[k] ??= { precioHa: l.precioHa!.toString(), moneda: l.monedaPrecio === "ARS" ? "ARS" : "USD", fecha: l.fecha.toISOString().slice(0, 10) };
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  return {
    siembrasRaw: siembras,
    props: {
      campanias: campanias.map((c) => ({ ...o(c.id, c.nombre), cultivo: c.cultivo?.nombre ?? "" })),
      campos: campos.map((c) => ({ ...o(c.id, c.nombre), superficie: (c.superficieTotal ?? c.lotes.reduce((a, l) => a + Number(l.superficie ?? 0), 0) ?? "").toString() })),
      lotes: lotes.map((l) => ({ ...o(l.id, l.nombre), campoId: String(l.campoId), superficie: l.superficie?.toString() ?? "" })),
      siembras: siembras.map((x) => ({ ...o(x.id, `${x.cultivo.nombre} · lote ${x.lote.nombre}`), campaniaId: String(x.campaniaId), loteId: String(x.loteId), campoId: String(x.lote.campoId), superficie: x.superficieSembrada.toString() })),
      tipos: tipos.map((t) => o(t.id, t.nombre)),
      equipos: equipos.map((e) => o(e.id, `${e.interno} ${e.marca ?? ""} ${e.modelo ?? ""}`.trim())),
      contratistas: contratistas.map((c) => o(c.id, c.razonSocial)),
      insumos: insumos.map((i) => ({ ...o(i.id, i.nombre), unidad: i.unidad.toLowerCase() })),
      articulosManual: insumos.map((i) => ({ nombre: i.nombre, categoria: CAT_MANUAL[i.categoria ?? ""] ?? "OTRO", unidad: UNI_MANUAL[i.unidad] ?? i.unidad.toLowerCase(), precio: i.precioCosto ? i.precioCosto.toString() : null, moneda: i.monedaPrecio === "ARS" ? "ARS" : "USD" })),
      depositos: depositos.map((d) => o(d.id, d.nombre)),
      lotesStock,
      stock: Object.fromEntries(stock.map((x) => [`${x.articuloId}-${x.depositoId}`, { cantidad: x.cantidad.toString(), costo: x.costoPromedio.toString() }])) as Record<string, { cantidad: string; costo: string }>,
      preciosContratista,
      divisas: divisas.map((x) => ({ fecha: x.fecha.toISOString().slice(0, 10), valor: x.valor.toString() })),
    },
  };
}
