// Mantenimientos: los repuestos se descuentan del stock (su costo sale del stock; no se carga dos veces).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { consumirTx, devolverTx } from "../agro/stock";

export interface EntradaMantenimiento {
  equipoId: string;
  fecha: string;
  tipo: string;
  servicio: string;
  km?: string;
  horas?: string;
  tallerId?: string;
  descripcion?: string;
  manoObra?: string;
  proximaFecha?: string;
  proximoKm?: string;
  proximasHoras?: string;
  repuestos: { articuloId: string; depositoId: string; cantidad: string }[];
  esDemo?: boolean;
}

const ent = (v?: string) => { const t = (v ?? "").replace(/\./g, "").trim(); return /^\d+$/.test(t) ? Number(t) : null; };
const dec = (v?: string) => { const p = parsearNumero(v ?? ""); return p && p !== "NaN" ? p : null; };

export async function crearMantenimiento(x: EntradaMantenimiento, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Record<string, string> }> {
  const e: Record<string, string> = {};
  const equipoId = ent(x.equipoId);
  if (!equipoId) e.equipoId = "Elegí el equipo";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) e.fecha = "Fecha obligatoria";
  if (!["PREVENTIVO", "CORRECTIVO"].includes(x.tipo)) e.tipo = "Tipo inválido";
  if (!x.servicio.trim()) e.servicio = "Indicá el servicio (ej. Service 20.000 km)";
  if (x.proximaFecha && !/^\d{4}-\d{2}-\d{2}$/.test(x.proximaFecha)) e.proximaFecha = "Fecha inválida";
  const lineas = x.repuestos.filter((r) => r.articuloId && r.cantidad).map((r, i) => {
    const c = dec(r.cantidad);
    if (!c || Number(c) <= 0 || !ent(r.depositoId)) e[`repuesto${i}`] = "Cantidad o depósito inválido";
    return { articuloId: Number(r.articuloId), depositoId: Number(r.depositoId), cantidad: c ?? "0" };
  });
  if (Object.keys(e).length) return { ok: false, errores: e };
  try {
    const id = await prisma.$transaction(async (tx) => {
      const eq = await tx.equipo.findFirst({ where: { id: equipoId!, activo: true } });
      if (!eq) throw new Error("Equipo inválido");
      const fecha = new Date(`${x.fecha}T00:00:00Z`);
      const km = ent(x.km);
      const m = await tx.mantenimiento.create({
        data: {
          equipoId: equipoId!, fecha, tipo: x.tipo, servicio: x.servicio.trim().slice(0, 120), km, horas: dec(x.horas), tallerId: ent(x.tallerId), descripcion: x.descripcion?.trim() || null,
          manoObra: dec(x.manoObra) ?? "0", proximaFecha: x.proximaFecha ? new Date(`${x.proximaFecha}T00:00:00Z`) : null, proximoKm: ent(x.proximoKm), proximasHoras: dec(x.proximasHoras),
          usuarioId, esDemo: x.esDemo ?? false,
        },
      });
      let repuestos = new Decimal(0);
      for (const l of lineas) repuestos = repuestos.add((await consumirTx(tx, { ...l, fecha, mantenimientoId: m.id, esDemo: x.esDemo, auto: true }, usuarioId)).costoTotal.toString());
      await tx.mantenimiento.update({ where: { id: m.id }, data: { costoRepuestos: repuestos.toString(), costoTotal: repuestos.add(dec(x.manoObra) ?? 0).toString() } });
      if (km && (eq.kilometros ?? 0) < km) await tx.equipo.update({ where: { id: eq.id }, data: { kilometros: km } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "mantenimiento", registroId: m.id, despues: { ...m, repuestos: lineas } }, tx);
      return m.id;
    });
    return { ok: true, id };
  } catch (err) {
    return { ok: false, errores: { _: (err as Error).message } };
  }
}

export async function anularMantenimiento(id: number, usuarioId: number, motivo: string) {
  await prisma.$transaction(async (tx) => {
    const m = await tx.mantenimiento.findUniqueOrThrow({ where: { id }, include: { repuestos: true } });
    if (m.anulado) throw new Error("Ya está anulado");
    for (const r of m.repuestos.filter((x) => x.tipo === "CONSUMO")) await devolverTx(tx, r.id, usuarioId, `Anulación de mantenimiento #${id}: ${motivo}`);
    await tx.mantenimiento.update({ where: { id }, data: { anulado: true, descripcion: [m.descripcion, `ANULADO: ${motivo}`].filter(Boolean).join(" · ") } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "mantenimiento", registroId: id, despues: { motivo } }, tx);
  });
}

/** Último mantenimiento no anulado por equipo y servicio (el que define el "próximo"). */
export async function ultimosPorServicio() {
  const todos = await prisma.mantenimiento.findMany({ where: { anulado: false, equipo: { activo: true } }, include: { equipo: true }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
  const vistos = new Set<string>();
  return todos.filter((m) => {
    const k = `${m.equipoId}|${m.servicio.toLowerCase()}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return m.proximaFecha || m.proximoKm || m.proximasHoras;
  });
}
