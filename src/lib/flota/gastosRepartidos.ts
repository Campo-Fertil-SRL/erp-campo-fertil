// Gastos de flota repartidos (FB-143): un mismo gasto (ej. un seguro de flota anual) se carga una vez y se reparte
// entre varios vehículos (en partes iguales o con el monto de cada uno) y/o en varios meses. Se crea un gasto por
// vehículo y por mes, todos en una transacción (todo o nada), con la referencia del reparto en la descripción.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";

export const CATEGORIAS_GASTO_FLOTA = ["LEYES_SOCIALES", "SEGURO", "PATENTE", "RASTREO", "VTV", "LAVADO", "MULTA", "OTRO"];
export const MAX_MESES = 60;

export interface EntradaGastoRepartido {
  fecha: string; // AAAA-MM-DD del primer mes
  categoria: string;
  descripcion: string;
  numeroFactura?: string | null;
  proveedorId?: number | null;
  observaciones?: string | null;
  importe: string; // total del gasto
  reparto: "IGUALES" | "MONTOS";
  equipos: { equipoId: number; importe?: string | null }[]; // con MONTOS, el importe de cada uno
  meses: number; // 1 = sin repartir en meses
}

/** Divide un importe en n partes con centavos exactos: la diferencia de redondeo va a la última. */
export function dividir(total: Decimal, n: number): Decimal[] {
  const parte = total.div(n).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total.sub(parte.mul(n - 1)) : parte));
}

/** Misma fecha k meses después (si el día no existe en ese mes, el último día del mes). */
export function sumarMeses(fecha: string, k: number): Date {
  const [a, m, d] = fecha.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + k + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + k, Math.min(d, ultimo)));
}

type Plan = { equipoId: number; fecha: Date; importe: Decimal; cuota: number }[];

export function planificar(e: EntradaGastoRepartido): { ok: true; plan: Plan } | { ok: false; errores: Record<string, string> } {
  const err: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) err.fecha = "Obligatorio";
  if (!CATEGORIAS_GASTO_FLOTA.includes(e.categoria)) err.categoria = "Elegí la categoría";
  if (!e.descripcion.trim()) err.descripcion = "Obligatorio";
  const total = /^\d+(\.\d{1,2})?$/.test(e.importe) ? new Decimal(e.importe) : null;
  if (!total || !total.gt(0)) err.importe = "Importe mayor a 0 (hasta 2 decimales)";
  if (!Number.isInteger(e.meses) || e.meses < 1 || e.meses > MAX_MESES) err.meses = `Entre 1 y ${MAX_MESES} meses`;
  const ids = e.equipos.map((x) => x.equipoId);
  if (!ids.length) err.equipos = "Elegí al menos un vehículo";
  else if (new Set(ids).size !== ids.length) err.equipos = "Hay un vehículo repetido";
  let partes: Decimal[] = [];
  if (total && ids.length && !err.equipos) {
    if (e.reparto === "MONTOS" && ids.length > 1) {
      const montos = e.equipos.map((x) => (x.importe && /^\d+(\.\d{1,2})?$/.test(x.importe) ? new Decimal(x.importe) : null));
      if (montos.some((m) => !m || m.isNegative())) err.equipos = "Completá el importe de cada vehículo";
      else if (!montos.reduce<Decimal>((a, m) => a.add(m!), new Decimal(0)).eq(total)) err.equipos = "La suma de los importes de cada vehículo tiene que dar el total";
      else partes = montos as Decimal[];
    } else partes = dividir(total, ids.length);
  }
  if (Object.keys(err).length) return { ok: false, errores: err };
  const plan: Plan = [];
  ids.forEach((equipoId, i) => dividir(partes[i], e.meses).forEach((importe, k) => plan.push({ equipoId, fecha: sumarMeses(e.fecha, k), importe, cuota: k + 1 })));
  return { ok: true, plan: plan.filter((p) => p.importe.gt(0)) };
}

export async function crearGastosRepartidos(e: EntradaGastoRepartido, usuarioId: number) {
  const r = planificar(e);
  if (!r.ok) return r;
  const equipos = await prisma.equipo.findMany({ where: { id: { in: e.equipos.map((x) => x.equipoId) }, activo: true }, select: { id: true } });
  if (equipos.length !== e.equipos.length) return { ok: false as const, errores: { equipos: "Hay un vehículo inexistente o inactivo" } };
  if (e.proveedorId && !(await prisma.proveedor.findFirst({ where: { id: e.proveedorId, activo: true } }))) return { ok: false as const, errores: { proveedorId: "Proveedor inválido" } };
  const nVeh = e.equipos.length;
  const ref = [nVeh > 1 ? `repartido entre ${nVeh} vehículos` : "", e.meses > 1 ? `${e.meses} meses` : ""].filter(Boolean).join(", ");
  const ids = await prisma.$transaction(async (tx) => {
    const creados: number[] = [];
    for (const p of r.plan) {
      const g = await tx.gastoFlota.create({ data: {
        fecha: p.fecha, equipoId: p.equipoId, categoria: e.categoria, importe: p.importe.toString(),
        descripcion: `${e.descripcion.trim()}${e.meses > 1 ? ` (cuota ${p.cuota}/${e.meses})` : ""}`.slice(0, 200),
        numeroFactura: e.numeroFactura?.trim() || null, proveedorId: e.proveedorId ?? null,
        observaciones: [e.observaciones?.trim(), ref ? `Gasto de ${new Decimal(e.importe).toFixed(2)} ${ref}` : ""].filter(Boolean).join(" · ") || null,
      } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos-flota", registroId: g.id, despues: g }, tx);
      creados.push(g.id);
    }
    return creados;
  });
  return { ok: true as const, ids };
}
