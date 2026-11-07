"use server";
import { revalidatePath } from "next/cache";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { parsearNumero } from "@/lib/validaciones";
import type { EstadoRapido } from "@/components/FormRapido";
import { LINEAS, detalleLinea, type Linea } from "@/lib/costos/resultadoCamiones";
import { unidadesDeEquipos } from "@/lib/flota/choferCamion";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Amortización mensual de un camión desde un mes: rige ese mes y los siguientes hasta que se cargue otra (FB-081). */
export async function guardarAmortizacionAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_flota.crear");
    const equipoId = Number(t(f, "equipoId"));
    const mes = t(f, "desde");
    const valor = parsearNumero(t(f, "valor"));
    const cuotasTxt = t(f, "cuotas");
    const cuotas = cuotasTxt ? Number(cuotasTxt) : null; // FB-134: cantidad de meses (vacío = hasta que se cargue otra)
    if (cuotas !== null && (!Number.isInteger(cuotas) || cuotas < 1 || cuotas > 600)) return { mensaje: "Cantidad de meses inválida", errores: { cuotas: "Número entero de meses (vacío = sin límite)" } };
    if (!equipoId) return { mensaje: "Elegí el camión", errores: { equipoId: "Obligatorio" } };
    if (!/^\d{4}-\d{2}$/.test(mes)) return { mensaje: "Elegí el mes desde el que rige", errores: { desde: "Obligatorio" } };
    if (valor === null || valor === "NaN" || new Decimal(valor).isNegative()) return { mensaje: "Valor inválido", errores: { valor: "Número (0 para dejar de amortizar)" } };
    const camion = await prisma.equipo.findFirst({ where: { id: equipoId, categoria: "CAMION" } });
    if (!camion) return { mensaje: "Camión inexistente" };
    const desde = new Date(`${mes}-01T00:00:00Z`);
    const antes = await prisma.amortizacionCamion.findUnique({ where: { equipoId_desde: { equipoId, desde } } });
    const a = await prisma.amortizacionCamion.upsert({ where: { equipoId_desde: { equipoId, desde } }, create: { equipoId, desde, valorMensual: valor, cuotas, usuarioId: u.id }, update: { valorMensual: valor, cuotas, usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: antes ? "EDITAR" : "CREAR", modulo: "gastos_flota", registroId: a.id, antes, despues: { amortizacion: a } });
    revalidatePath("/resultado-camiones");
    return { ok: true, mensaje: `Amortización de ${camion.interno} guardada desde ${mes.split("-").reverse().join("/")}${cuotas ? `, por ${cuotas} mes(es)` : ""}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

/** Composición de un renglón del estado de resultados, para el popup (FB-151). */
export async function detalleLineaAccion(desde: string, hasta: string, linea: string, camionId: number | null) {
  await requerirPermiso("rentabilidad.ver");
  if (!LINEAS.some(([k]) => k === linea) || !/^\d{4}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}$/.test(hasta)) return { items: [] };
  const items = await detalleLinea(desde, hasta, linea as Linea, camionId);
  const ids = [...new Set(items.map((i) => i.camionId).filter((x): x is number => x !== null))];
  const unidad = await unidadesDeEquipos(ids);
  return { items: items.map((i) => ({ mes: i.mes, fecha: i.fecha, camion: i.camionId === null ? "Sin camión asignado" : unidad.get(i.camionId) ?? "", concepto: i.concepto, grupo: i.grupo, importe: Number(i.importe.toFixed(2)) })) };
}

/** $/km estimado de service o cubiertas desde un mes (FB-155): rige ese mes y los siguientes hasta que se cargue otro; 0 = deja de usarse. */
export async function guardarCostoKmAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_flota.crear");
    const tipo = t(f, "tipo");
    const mes = t(f, "desde");
    const valor = parsearNumero(t(f, "valor"));
    if (!["SERVICE", "CUBIERTAS"].includes(tipo)) return { mensaje: "Elegí qué es", errores: { tipo: "Obligatorio" } };
    if (!/^\d{4}-\d{2}$/.test(mes)) return { mensaje: "Elegí el mes desde el que rige", errores: { desde: "Obligatorio" } };
    if (valor === null || valor === "NaN" || new Decimal(valor).isNegative()) return { mensaje: "Valor inválido", errores: { valor: "Número ($ por km; 0 para dejar de usarlo)" } };
    const desde = new Date(`${mes}-01T00:00:00Z`);
    const antes = await prisma.costoKmEstimado.findUnique({ where: { tipo_desde: { tipo, desde } } });
    const r = await prisma.costoKmEstimado.upsert({ where: { tipo_desde: { tipo, desde } }, create: { tipo, desde, valor, usuarioId: u.id }, update: { valor, usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: antes ? "EDITAR" : "CREAR", modulo: "gastos_flota", registroId: r.id, antes, despues: { costoKmEstimado: r } });
    revalidatePath("/resultado-camiones");
    return { ok: true, mensaje: `${tipo === "SERVICE" ? "Service" : "Cubiertas"}: $ ${valor}/km desde ${mes.split("-").reverse().join("/")}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
