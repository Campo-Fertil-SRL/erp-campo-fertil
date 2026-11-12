// Opciones del formulario de ingreso a planta (FB-160).
import { prisma } from "../db";
import { numeroViaje } from "../viajes/calculos";
import { parametroNumero } from "../viajes/consultas";

export async function opcionesIngreso(viajeActual?: number | null) {
  const hace = new Date(Date.now() - 120 * 86400000);
  const [cereales, clientes, campos, lotes, campanias, silos, viajes, precios, dolares, iva] = await Promise.all([
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, humedadBase: true } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true, interno: true } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.lote.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, campoId: true } }),
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" }, select: { id: true, nombre: true } }),
    prisma.siloPlanta.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, productoId: true } }),
    // Viajes marcados «Ingreso en planta» (FB-167), recientes y todavía sin su ingreso (y el actual, al editar).
    // El formulario muestra solo los del cereal que se está ingresando.
    prisma.viaje.findMany({
      where: { estado: { not: "CANCELADO" }, OR: [{ vaAPlanta: true, fecha: { gte: hace }, ingresoPlanta: null }, ...(viajeActual ? [{ id: viajeActual }] : [])] },
      orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 400,
      include: { origen: true, destino: true, chofer: true, camion: true, acoplado: true, transportista: true, cliente: true },
    }),
    prisma.precioServicioPlanta.findMany(),
    // FB-177: dólar BNA divisa venta (y el BCRA A 3500 de respaldo) para proponerlo según la fecha del ingreso
    prisma.cotizacion.findMany({ where: { tipo: { in: ["DOLAR_DIVISA", "DOLAR_BCRA"] }, fecha: { gte: new Date(Date.now() - 400 * 86400000) } }, orderBy: { fecha: "asc" }, select: { fecha: true, valor: true, tipo: true } }),
    parametroNumero("IVA_SERVICIOS_PLANTA", 21),
  ]);
  return {
    cereales: cereales.map((c) => ({ valor: String(c.id), etiqueta: c.nombre, humedadBase: c.humedadBase?.toString() ?? "" })),
    productores: clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial, interno: c.interno })),
    campos: campos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
    lotes: lotes.map((l) => ({ valor: String(l.id), etiqueta: l.nombre, campoId: String(l.campoId) })),
    campanias: campanias.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
    silos: silos.map((s) => ({ valor: String(s.id), etiqueta: s.nombre, productoId: s.productoId ? String(s.productoId) : "" })),
    viajes: viajes.map((v) => ({
      valor: String(v.id),
      etiqueta: `${numeroViaje(v.numero)} · ${v.fecha.toISOString().slice(0, 10).split("-").reverse().join("/")} · ${v.origen.nombre} → ${v.destino.nombre} · ${v.tipoTransporte === "CONTRATADO" ? v.transportista?.razonSocial ?? "fletero" : v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : ""}${v.cartaPorte ? ` · ${v.cartaPorte}` : ""}`,
      fecha: v.fecha.toISOString().slice(0, 10), productoId: v.productoId ? String(v.productoId) : "", cartaPorte: v.cartaPorte ?? "",
      kg: v.toneladasDestino ?? v.toneladas ? String(Math.round(Number(v.toneladasDestino ?? v.toneladas) * 1000)) : "",
      transporte: v.tipoTransporte === "CONTRATADO" ? v.transportista?.razonSocial ?? "" : "Propio",
      chofer: v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "",
      patente: [v.camion?.patente, v.acoplado?.patente].filter(Boolean).join(" + "),
      localidad: v.origen.nombre,
    })),
    precios: precios.map((p) => ({ servicio: p.servicio, clienteId: p.clienteId ? String(p.clienteId) : "", precio: p.precioUsd.toString(), desde: p.desde.toISOString().slice(0, 10) })),
    dolares: dolares.map((d) => ({ fecha: d.fecha.toISOString().slice(0, 10), valor: d.valor.toString(), bcra: d.tipo === "DOLAR_BCRA" })),
    iva,
  };
}
export type OpcionesIngreso = Awaited<ReturnType<typeof opcionesIngreso>>;
