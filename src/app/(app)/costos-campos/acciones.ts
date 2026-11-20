"use server";
import { revalidatePath } from "next/cache";
import { revalorizarCosechas } from "@/lib/planta/contratos";
import { redirect } from "next/navigation";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { parsearNumero } from "@/lib/validaciones";
import { anularPagoArrendamiento, registrarPagoArrendamiento } from "@/lib/agro/arrendamiento";
import { guardarContrato, quitarContrato } from "@/lib/agro/contratos";
import { actualizarCotizaciones, dia, esTipoCotizacion, esTipoPrecioManual, traerDivisaRango, traerNovilloRango, traerPizarraRango } from "@/lib/cotizaciones";
import type { EstadoRapido } from "@/components/FormRapido";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function registrarPagoArrendamientoAccion(campoId: number, ciclo: string, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("campos.editar");
    const cant = parsearNumero(t(f, "cantidad"));
    if (!cant || cant === "NaN") return { mensaje: "Cantidad inválida", errores: { cantidad: "Inválida" } };
    // Si es un pago de hoy o de días recientes y todavía no está la cotización, se intenta traerla primero
    await actualizarCotizaciones().catch(() => null);
    const r = await registrarPagoArrendamiento({ campoId, ciclo, fecha: t(f, "fecha"), cantidad: cant, observaciones: t(f, "observaciones"), contratoId: /^\d+$/.test(t(f, "contratoId")) ? Number(t(f, "contratoId")) : null }, u.id);
    if (!r.ok) return { mensaje: r.error };
    revalidatePath(`/campos/${campoId}`);
    revalidatePath("/costos-campos");
    return { ok: true, mensaje: "Pago registrado." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

/** FB-178: alta o edición de un contrato de arrendamiento del campo. */
export async function guardarContratoAccion(campoId: number, contratoId: number | null, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("campos.editar");
    const k = (n: string) => t(f, n);
    const r = await guardarContrato(campoId, { razonSocialId: k("razonSocialId"), arrendador: k("arrendador"), uso: k("uso"), hectareas: k("hectareas"), forma: k("forma"), moneda: k("moneda"), grano: k("grano"), valorHa: k("valorHa"), referencia: k("referencia"), inicio: k("inicio"), vencimiento: k("vencimiento"), observaciones: k("observaciones") }, contratoId, u.id);
    if (!r.ok) return { mensaje: r.errores.general ?? "Revisá los datos marcados", errores: r.errores };
    revalidatePath(`/campos/${campoId}`);
    revalidatePath("/costos-campos");
    return { ok: true, mensaje: contratoId ? "Contrato actualizado." : "Contrato agregado." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

export async function quitarContratoAccion(contratoId: number, campoId: number) {
  const u = await requerirPermiso("campos.editar");
  await quitarContrato(contratoId, u.id);
  revalidatePath(`/campos/${campoId}`);
  revalidatePath("/costos-campos");
}

export async function anularPagoArrendamientoAccion(id: number, campoId: number) {
  const u = await requerirPermiso("campos.editar");
  await anularPagoArrendamiento(id, u.id);
  revalidatePath(`/campos/${campoId}`);
  revalidatePath("/costos-campos");
}

export async function traerCotizacionesAccion() {
  await requerirPermiso("campos.editar");
  await actualizarCotizaciones(true);
  await revalorizarCosechas(); // FB-232
  revalidatePath("/cotizaciones");
  revalidatePath("/costos-campos");
  redirect("/cotizaciones?traidas=1"); // FB-195: que se vea que terminó y qué trajo
}

/** Carga a mano (o corrige) la cotización de un día. Lo cargado a mano no se pisa al traer de internet. */
export async function cargarCotizacionAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("campos.editar");
    const tipo = t(f, "tipo"), fecha = t(f, "fecha"), valor = parsearNumero(t(f, "valor"));
    // FB-231: también el precio manual de un cereal sin pizarra
    if (!esTipoCotizacion(tipo) && !(esTipoPrecioManual(tipo) && (await prisma.productoCarga.count({ where: { id: Number(tipo.slice(7)) } })))) return { mensaje: "Elegí qué cotización es", errores: { tipo: "Obligatorio" } };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { mensaje: "Fecha inválida", errores: { fecha: "Obligatoria" } };
    if (!valor || valor === "NaN" || !new Decimal(valor).gt(0)) return { mensaje: "Valor inválido", errores: { valor: "Mayor a cero" } };
    const f0 = dia(fecha);
    if (f0.getTime() > dia(new Date()).getTime()) return { mensaje: "La fecha no puede ser futura", errores: { fecha: "Futura" } };
    const antes = await prisma.cotizacion.findUnique({ where: { tipo_fecha: { tipo, fecha: f0 } } });
    const c = await prisma.cotizacion.upsert({ where: { tipo_fecha: { tipo, fecha: f0 } }, create: { tipo, fecha: f0, valor, fuente: "MANUAL", usuarioId: u.id }, update: { valor, fuente: "MANUAL", usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: antes ? "EDITAR" : "CREAR", modulo: "cotizaciones", registroId: c.id, antes, despues: c });
    await revalorizarCosechas(); // FB-232
    revalidatePath("/cotizaciones");
    revalidatePath("/costos-campos");
    return { ok: true, mensaje: "Cotización guardada." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

/** FB-197/198: trae del histórico del Banco Nación el dólar divisa de un día o de un rango (desde / hasta). */
export async function traerDivisaAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    await requerirPermiso("campos.editar");
    const desde = t(f, "desde"), hasta = t(f, "hasta") || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return { mensaje: "Elegí desde qué fecha", errores: { desde: "Obligatoria" } };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta) || hasta < desde) return { mensaje: "La fecha «hasta» tiene que ser posterior", errores: { hasta: "Inválida" } };
    if ((dia(hasta).getTime() - dia(desde).getTime()) / 86400000 > 180) return { mensaje: "Elegí un rango de hasta 6 meses", errores: { desde: "Rango muy largo" } };
    // FB-200: además del divisa del rango, todo lo demás (dólar oficial con su historial, pizarra, índice novillo)
    // FB-222: también el índice novillo de cada mes del rango
    // FB-223: y la pizarra de cada cereal de cada día del rango (consulta de la Bolsa)
    const [r, todo, nov, piz] = await Promise.all([traerDivisaRango(dia(desde), dia(hasta)), actualizarCotizaciones(true), traerNovilloRango(dia(desde), dia(hasta)), traerPizarraRango(dia(desde), dia(hasta))]);
    await revalorizarCosechas(); // FB-232
    revalidatePath("/cotizaciones");
    const divisa = !r.dias ? "ya estaban todos los días" : r.errores.length === r.dias ? `no se pudo traer (${r.errores[0]})` : `${r.nuevos} día(s) nuevos de ${r.dias}${r.errores.length ? ` · sin cotización o sin respuesta: ${r.errores.length}` : ""}`;
    const novillo = [...nov.textos, ...nov.errores].join(" · ") || "—";
    const pizarra = `${piz.textos.join(", ")}${piz.nuevos ? ` (${piz.nuevos} nuevos)` : piz.textos.length ? " (ya estaban)" : ""}${piz.errores.length ? ` · ${piz.errores.join(" · ")}` : ""}` || "—";
    const res = todo ? ` · Dólar oficial: ${todo.dolar} · Pizarra del rango: ${pizarra}` : ` · Pizarra del rango: ${pizarra}`;
    return { ok: r.errores.length < r.dias || !r.dias, mensaje: `Dólar divisa: ${divisa}${res} · Índice novillo por mes: ${novillo}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
