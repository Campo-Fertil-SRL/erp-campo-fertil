// Gastos de flota repartidos (FB-143): un mismo gasto (ej. un seguro de flota anual) se carga una vez y se reparte
// entre varios vehículos (en partes iguales o con el monto de cada uno) y/o en varios meses. Se crea un gasto por
// vehículo y por mes, todos en una transacción (todo o nada), con la referencia del reparto en la descripción.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";

export const MAX_MESES = 60;

export interface EntradaGastoRepartido {
  fecha: string; // AAAA-MM-DD del primer mes
  categoria: string; // código de una categoría activa (FB-150)
  descripcion: string;
  numeroFactura?: string | null;
  proveedorId?: number | null;
  observaciones?: string | null;
  importe: string; // total del gasto
  reparto: "IGUALES" | "MONTOS" | "USO"; // USO (FB-147): estimado según el uso del mes (km del GPS o viajes)
  equipos: { equipoId: number; importe?: string | null }[]; // con MONTOS, el importe de cada uno
  meses: number; // 1 = sin repartir en meses
  modoMeses?: "DIVIDIR" | "REPETIR"; // FB-149: dividir el total en los meses, o repetir el mismo importe cada mes (como una amortización)
  pesos?: Record<number, number>; // con USO: el peso de cada vehículo (lo calcula el servidor, ver usoDelMes)
}

/** Uso de cada vehículo en el mes de la fecha (FB-147), para repartir un gasto como estimación: los km informados en
 *  «Km por mes» (GPS); si ninguno tiene km ese mes, la cantidad de viajes (como tractor o como acoplado). */
export async function usoDelMes(fecha: string, ids: number[]): Promise<{ fuente: "km" | "viajes" | null; mes: string; pesos: Record<number, number> }> {
  const mes = fecha.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mes) || !ids.length) return { fuente: null, mes, pesos: {} };
  const ini = new Date(`${mes}-01T00:00:00Z`), fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
  const km = await prisma.kmMensualEquipo.findMany({ where: { mes: ini, equipoId: { in: ids } }, select: { equipoId: true, km: true } });
  if (km.some((k) => k.km > 0)) return { fuente: "km", mes, pesos: Object.fromEntries(ids.map((id) => [id, km.find((k) => k.equipoId === id)?.km ?? 0])) };
  const viajes = await prisma.viaje.findMany({ where: { fecha: { gte: ini, lte: fin }, estado: { not: "CANCELADO" }, OR: [{ camionId: { in: ids } }, { acopladoId: { in: ids } }] }, select: { camionId: true, acopladoId: true } });
  const pesos = Object.fromEntries(ids.map((id) => [id, viajes.filter((v) => v.camionId === id || v.acopladoId === id).length]));
  return { fuente: Object.values(pesos).some((n) => n > 0) ? "viajes" : null, mes, pesos };
}

/** Divide un total en proporción a los pesos, con centavos exactos (la diferencia de redondeo va al último con peso). */
export function proporcional(total: Decimal, pesos: number[]): Decimal[] {
  const suma = pesos.reduce((a, b) => a + b, 0);
  const ultimo = pesos.map((p) => p > 0).lastIndexOf(true);
  const partes = pesos.map((p) => total.mul(p).div(suma).toDecimalPlaces(2, Decimal.ROUND_DOWN));
  partes[ultimo] = total.sub(partes.reduce((a, x, i) => (i === ultimo ? a : a.add(x)), new Decimal(0)));
  return partes;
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
  if (!e.categoria) err.categoria = "Elegí la categoría";
  if (!e.descripcion.trim()) err.descripcion = "Obligatorio";
  const total = /^\d+(\.\d{1,2})?$/.test(e.importe) ? new Decimal(e.importe) : null;
  if (!total || !total.gt(0)) err.importe = "Importe mayor a 0 (hasta 2 decimales)";
  if (!Number.isInteger(e.meses) || e.meses < 1 || e.meses > MAX_MESES) err.meses = `Entre 1 y ${MAX_MESES} meses`;
  const ids = e.equipos.map((x) => x.equipoId);
  if (!ids.length) err.equipos = "Elegí al menos un vehículo";
  else if (new Set(ids).size !== ids.length) err.equipos = "Hay un vehículo repetido";
  let partes: Decimal[] = [];
  if (total && ids.length && !err.equipos) {
    if (e.reparto === "USO" && ids.length > 1) {
      const pesos = ids.map((id) => e.pesos?.[id] ?? 0);
      if (!pesos.some((x) => x > 0)) err.equipos = "No hay km ni viajes cargados ese mes para esos vehículos: repartilo en partes iguales o con el monto de cada uno";
      else partes = proporcional(total, pesos);
    } else if (e.reparto === "MONTOS" && ids.length > 1) {
      const montos = e.equipos.map((x) => (x.importe && /^\d+(\.\d{1,2})?$/.test(x.importe) ? new Decimal(x.importe) : null));
      if (montos.some((m) => !m || m.isNegative())) err.equipos = "Completá el importe de cada vehículo";
      else if (!montos.reduce<Decimal>((a, m) => a.add(m!), new Decimal(0)).eq(total)) err.equipos = "La suma de los importes de cada vehículo tiene que dar el total";
      else partes = montos as Decimal[];
    } else partes = dividir(total, ids.length);
  }
  if (Object.keys(err).length) return { ok: false, errores: err };
  const plan: Plan = [];
  const repetir = e.modoMeses === "REPETIR";
  ids.forEach((equipoId, i) => (repetir ? Array.from({ length: e.meses }, () => partes[i]) : dividir(partes[i], e.meses)).forEach((importe, k) => plan.push({ equipoId, fecha: sumarMeses(e.fecha, k), importe, cuota: k + 1 })));
  return { ok: true, plan: plan.filter((p) => p.importe.gt(0)) };
}

export async function crearGastosRepartidos(e: EntradaGastoRepartido, usuarioId: number) {
  let uso: Awaited<ReturnType<typeof usoDelMes>> | null = null;
  if (e.reparto === "USO" && e.equipos.length > 1) { uso = await usoDelMes(e.fecha, e.equipos.map((x) => x.equipoId)); e = { ...e, pesos: uso.pesos }; } // el servidor calcula los pesos, nunca los toma del formulario
  const r = planificar(e);
  if (!r.ok) return r;
  const cat = await prisma.categoriaGastoFlota.findFirst({ where: { codigo: e.categoria, activo: true } });
  if (!cat) return { ok: false as const, errores: { categoria: "Categoría inexistente o inactiva" } };
  const equipos = await prisma.equipo.findMany({ where: { id: { in: e.equipos.map((x) => x.equipoId) }, activo: true }, select: { id: true } });
  if (equipos.length !== e.equipos.length) return { ok: false as const, errores: { equipos: "Hay un vehículo inexistente o inactivo" } };
  if (e.proveedorId && !(await prisma.proveedor.findFirst({ where: { id: e.proveedorId, activo: true } }))) return { ok: false as const, errores: { proveedorId: "Proveedor inválido" } };
  const nVeh = e.equipos.length;
  const ref = [nVeh > 1 ? `repartido entre ${nVeh} vehículos${uso?.fuente ? ` según ${uso.fuente === "km" ? "los km" : "los viajes"} de ${uso.mes.split("-").reverse().join("/")} (estimado)` : ""}` : "", e.meses > 1 ? (e.modoMeses === "REPETIR" ? `repetido ${e.meses} meses desde ${e.fecha.split("-").reverse().join("/")}` : `${e.meses} meses`) : ""].filter(Boolean).join(", ");
  const ids = await prisma.$transaction(async (tx) => {
    const creados: number[] = [];
    for (const p of r.plan) {
      const g = await tx.gastoFlota.create({ data: {
        fecha: p.fecha, equipoId: p.equipoId, categoria: cat.codigo, categoriaId: cat.id, importe: p.importe.toString(),
        descripcion: `${e.descripcion.trim()}${e.meses > 1 ? ` (${e.modoMeses === "REPETIR" ? "mes" : "cuota"} ${p.cuota}/${e.meses})` : ""}`.slice(0, 200),
        numeroFactura: e.numeroFactura?.trim() || null, proveedorId: e.proveedorId ?? null,
        observaciones: [e.observaciones?.trim(), ref ? `Gasto de ${new Decimal(e.importe).toFixed(2)}${e.modoMeses === "REPETIR" && e.meses > 1 ? " por mes" : ""} ${ref}` : ""].filter(Boolean).join(" · ") || null,
      } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos-flota", registroId: g.id, despues: g }, tx);
      creados.push(g.id);
    }
    return creados;
  });
  return { ok: true as const, ids };
}
