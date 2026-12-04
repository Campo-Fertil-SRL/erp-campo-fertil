// Opciones de los filtros de reportes (solo se consultan las que el reporte usa).
import { unidadesDeEquipos } from "../flota/choferCamion";
import { prisma } from "../db";
import type { FiltroId } from "./catalogo";

export interface Opcion { id: number; nombre: string; grupo?: number }

export async function opcionesFiltros(filtros: FiltroId[]): Promise<Partial<Record<FiltroId, Opcion[]>>> {
  const usa = (f: FiltroId) => filtros.includes(f);
  const [campanias, campos, lotes, cultivos, clientes, proveedores, equipos, choferes, agronomos] = await Promise.all([
    usa("campania") ? prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" }, select: { id: true, nombre: true } }) : [],
    usa("campo") || usa("lote") ? prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }) : [],
    usa("lote") ? prisma.lote.findMany({ where: { activo: true }, orderBy: [{ campo: { nombre: "asc" } }, { nombre: "asc" }], select: { id: true, nombre: true, campoId: true, campo: { select: { nombre: true } } } }) : [],
    usa("cultivo") ? prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }) : [],
    usa("cliente") ? prisma.cliente.findMany({ orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }) : [],
    usa("proveedor") ? prisma.proveedor.findMany({ orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }) : [],
    usa("camion") ? prisma.equipo.findMany({ orderBy: [{ categoria: "asc" }, { patente: "asc" }, { interno: "asc" }], select: { id: true, patente: true, interno: true, categoria: true } }) : [],
    usa("chofer") ? prisma.chofer.findMany({ orderBy: [{ apellido: "asc" }, { nombre: "asc" }], select: { id: true, apellido: true, nombre: true } }) : [],
    usa("agronomo") ? prisma.agronomo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }) : [],
  ]);
  const CAT: Record<string, string> = { CAMION: "Camión", ACOPLADO: "Acoplado", OTRO: "Equipo", MOVILIDAD: "Movilidad" };
  const unidad = await unidadesDeEquipos(equipos.filter((e) => e.categoria === "CAMION").map((e) => e.id)); // FB-146
  return {
    campania: campanias,
    campo: campos,
    lote: lotes.map((l) => ({ id: l.id, nombre: `${l.campo.nombre} · ${l.nombre}`, grupo: l.campoId })),
    cultivo: cultivos,
    cliente: clientes.map((c) => ({ id: c.id, nombre: c.razonSocial })),
    proveedor: proveedores.map((p) => ({ id: p.id, nombre: p.razonSocial })),
    camion: equipos.map((e) => ({ id: e.id, nombre: `${CAT[e.categoria] ?? e.categoria} ${unidad.get(e.id) ?? e.patente ?? e.interno}` })),
    chofer: choferes.map((c) => ({ id: c.id, nombre: `${c.apellido}, ${c.nombre}` })),
    agronomo: agronomos,
  };
}
