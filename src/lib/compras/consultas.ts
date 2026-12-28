import { prisma } from "../db";
import { ALICUOTAS_IVA } from "./calculos";
import { centrosCosto } from "../costos/centros";
import { ultimosPrecios } from "./ordenes";

const TIPO_ARTICULO: Record<string, string> = { INSUMO_AGRO: "insumo", REPUESTO: "repuesto", CUBIERTA: "cubierta", COMBUSTIBLE: "combustible", OTRO: "otro" };

/** Opciones del formulario de orden de compra (el artículo trae el último precio pagado para sugerirlo). */
export async function opcionesOrden() {
  const [proveedores, depositos, articulos, equipos, campos, precios, centros] = await Promise.all([
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { id: "asc" } }),
    prisma.articulo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.equipo.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    ultimosPrecios(),
    centrosCosto(),
  ]);
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  return {
    proveedores: proveedores.map((p) => o(p.id, p.razonSocial)),
    depositos: depositos.map((d) => o(d.id, d.nombre)),
    articulos: articulos.map((a) => ({ ...o(a.id, `${a.nombre} (${TIPO_ARTICULO[a.tipo] ?? a.tipo.toLowerCase()})`), tipo: a.tipo, unidad: a.unidad, precio: precios.get(a.id)?.precio, alicuota: precios.get(a.id)?.alicuota, moneda: precios.get(a.id)?.moneda })),
    equipos: equipos.map((e) => o(e.id, e.patente ?? e.interno)),
    campos: campos.map((c) => o(c.id, c.nombre)),
    centros,
    alicuotas: ALICUOTAS_IVA,
  };
}
