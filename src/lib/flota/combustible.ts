// Cargas de combustible: una sola carga alimenta consumo del equipo, costo del viaje o labor y costo por km.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { tramosConsumo, consumosAnormales, resumenConsumo } from "./calculos";

export interface EntradaCarga {
  fecha: string;
  equipoId: string;
  choferId?: string;
  proveedorId?: string;
  viajeId?: string;
  laborId?: string;
  litros: string;
  precioLitro: string;
  odometro?: string;
  horometro?: string;
  tanqueLleno?: boolean;
  comprobante?: string;
  observaciones?: string;
  esDemo?: boolean;
}

const ent = (v?: string) => (v && /^\d+$/.test(v.trim()) ? Number(v) : null);
const dec = (v?: string) => { const p = parsearNumero(v ?? ""); return p && p !== "NaN" ? p : null; };

export async function crearCarga(x: EntradaCarga, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Record<string, string> }> {
  const e: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) e.fecha = "Fecha obligatoria";
  const equipoId = ent(x.equipoId);
  if (!equipoId) e.equipoId = "Elegí el equipo";
  const litros = dec(x.litros), precio = dec(x.precioLitro);
  if (!litros || Number(litros) <= 0 || Number(litros) > 2000) e.litros = "Litros inválidos";
  if (!precio || Number(precio) <= 0) e.precioLitro = "Precio inválido";
  const odometro = x.odometro?.trim() ? ent(x.odometro.replace(/\./g, "")) : null;
  if (x.odometro?.trim() && odometro === null) e.odometro = "Km inválidos";
  if (Object.keys(e).length) return { ok: false, errores: e };
  try {
    const id = await prisma.$transaction(async (tx) => {
      const eq = await tx.equipo.findFirst({ where: { id: equipoId!, activo: true } });
      if (!eq) throw new Error("Equipo inválido");
      if (odometro !== null) {
        const anterior = await tx.cargaCombustible.findFirst({ where: { equipoId: equipoId!, activo: true, odometro: { not: null }, fecha: { lte: new Date(`${x.fecha}T00:00:00Z`) } }, orderBy: { odometro: "desc" } });
        if (anterior && odometro < anterior.odometro!) throw new Error(`Los km (${odometro}) son menores a los de la carga anterior (${anterior.odometro})`);
      }
      const viajeId = ent(x.viajeId);
      if (viajeId && !(await tx.viaje.findFirst({ where: { id: viajeId, camionId: equipoId! } }))) throw new Error("El viaje elegido no es de este camión");
      const importe = new Decimal(litros!).mul(precio!).toDecimalPlaces(2);
      const c = await tx.cargaCombustible.create({
        data: {
          fecha: new Date(`${x.fecha}T00:00:00Z`), equipoId: equipoId!, choferId: ent(x.choferId), proveedorId: ent(x.proveedorId), viajeId, laborId: ent(x.laborId),
          litros: litros!, precioLitro: precio!, importe: importe.toString(), odometro, horometro: dec(x.horometro), tanqueLleno: x.tanqueLleno ?? true,
          comprobante: x.comprobante?.trim() || null, observaciones: x.observaciones?.trim() || null, usuarioId, esDemo: x.esDemo ?? false,
        },
      });
      // El odómetro/horómetro del equipo se actualiza si la carga informa uno mayor.
      if (odometro !== null && (eq.kilometros ?? 0) < odometro) await tx.equipo.update({ where: { id: eq.id }, data: { kilometros: odometro } });
      const hs = dec(x.horometro);
      if (hs && (eq.horas ?? 0) < Number(hs)) await tx.equipo.update({ where: { id: eq.id }, data: { horas: Math.round(Number(hs)) } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: c.id, despues: c }, tx);
      return c.id;
    });
    return { ok: true, id };
  } catch (err) {
    return { ok: false, errores: { _: (err as Error).message } };
  }
}

export async function anularCarga(id: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const c = await tx.cargaCombustible.findUniqueOrThrow({ where: { id } });
    if (!c.activo) return;
    await tx.cargaCombustible.update({ where: { id }, data: { activo: false } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "combustible", registroId: id, antes: { activo: true }, despues: { activo: false } }, tx);
  });
}

/** Consumo por equipo (tanque lleno a tanque lleno) y tramos anormales. */
export async function consumoEquipo(equipoId: number, tolerancia: number) {
  const cargas = await prisma.cargaCombustible.findMany({ where: { equipoId, activo: true }, orderBy: { fecha: "asc" } });
  const tramos = tramosConsumo(cargas);
  return { cargas, tramos, resumen: resumenConsumo(tramos), anormales: consumosAnormales(tramos, tolerancia) };
}

/**
 * FB-335: cargas importadas de planilla («Importado de planilla»), opcionalmente entre dos fechas, para BORRARLAS
 * definitivamente y volver a importarlas. No toca las cargadas a mano, las del chofer ni las que salieron del acopio.
 * Cada carga borrada queda completa en la auditoría (para poder recuperar un dato si hiciera falta).
 */
const ORIGEN_IMPORTADA = "Importado de planilla";
function whereImportadas(r: { desde?: Date | null; hasta?: Date | null }) {
  return { observaciones: ORIGEN_IMPORTADA, ...(r.desde || r.hasta ? { fecha: { ...(r.desde ? { gte: r.desde } : {}), ...(r.hasta ? { lte: r.hasta } : {}) } } : {}) };
}
export async function resumenCargasImportadas(r: { desde?: Date | null; hasta?: Date | null } = {}) {
  const a = await prisma.cargaCombustible.aggregate({ where: whereImportadas(r), _count: true, _sum: { litros: true, importe: true }, _min: { fecha: true }, _max: { fecha: true } });
  return { cantidad: a._count, litros: Number(a._sum.litros ?? 0), importe: Number(a._sum.importe ?? 0), desde: a._min.fecha, hasta: a._max.fecha };
}
export async function borrarCargasImportadas(r: { desde?: Date | null; hasta?: Date | null }, esperadas: number, usuarioId: number): Promise<{ ok: true; borradas: number } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const delAcopio = (await tx.movimientoAcopio.findMany({ where: { cargaCombustibleId: { not: null } }, select: { cargaCombustibleId: true } })).map((m) => m.cargaCombustibleId!);
    const cargas = await tx.cargaCombustible.findMany({ where: { ...whereImportadas(r), id: { notIn: delAcopio } }, include: { equipo: { select: { interno: true, patente: true } }, proveedor: { select: { razonSocial: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] });
    if (cargas.length !== esperadas) return { ok: false as const, error: `Cambiaron las cargas (ahora son ${cargas.length}): revisá de nuevo antes de borrar` };
    if (!cargas.length) return { ok: false as const, error: "No hay cargas importadas para borrar" };
    await tx.cargaCombustible.deleteMany({ where: { id: { in: cargas.map((c) => c.id) } } });
    await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "combustible", antes: { motivo: "Borrado de cargas importadas para volver a importarlas", desde: r.desde ?? null, hasta: r.hasta ?? null, cantidad: cargas.length, cargas }, despues: null }, tx);
    return { ok: true as const, borradas: cargas.length };
  }, { timeout: 180000 });
}
