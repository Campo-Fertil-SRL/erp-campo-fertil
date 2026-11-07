// Rentabilidad de flota (FB-161): operaciones que guardan datos — cierres de mes, ajustes posteriores, gastos
// compartidos y el historial de asociaciones tractor + acoplado. Todo queda auditado.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { dec } from "../costos/calculos";
import { parsearNumero as parsearTexto } from "../validaciones";
const parsearNumero = (v: string) => { const t = parsearTexto(v); return t === null ? null : new Decimal(t); };
import { CRITERIOS_REPARTO, esLinea, SECCION_DE, type CriterioReparto, type ItemRF } from "./calculos";
import { mesFlotaEnVivo, type MesFlota } from "./motor";

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const mesActual = () => new Date().toISOString().slice(0, 7);

// ─── Cierres ───

/** Cierra un mes ya terminado: guarda la foto de cada importe con su origen. Desde ahí el reporte usa la foto. */
export async function cerrarMes(mes: string, usuarioId: number, observaciones?: string) {
  if (!MES.test(mes)) return { ok: false as const, mensaje: "Mes inválido" };
  if (mes >= mesActual()) return { ok: false as const, mensaje: "Solo se pueden cerrar meses ya terminados" };
  if (await prisma.cierreRentabilidad.findUnique({ where: { mes } })) return { ok: false as const, mensaje: "El mes ya está cerrado" };
  const foto = await mesFlotaEnVivo(mes);
  const c = await prisma.$transaction(async (tx) => {
    const c = await tx.cierreRentabilidad.create({ data: { mes, datos: foto as unknown as object, observaciones: observaciones?.trim() || null, usuarioId } });
    await auditar({ usuarioId, operacion: "CERRAR", modulo: "rentabilidad-flota", registroId: c.id, despues: { mes, importes: foto.items.length } }, tx);
    return c;
  });
  return { ok: true as const, id: c.id };
}

/** Reabre un mes cerrado (queda la foto en la auditoría). Los ajustes del mes se anulan: el mes vuelve a calcularse en vivo. */
export async function reabrirMes(mes: string, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, mensaje: "Indicá el motivo" };
  const c = await prisma.cierreRentabilidad.findUnique({ where: { mes } });
  if (!c) return { ok: false as const, mensaje: "El mes no está cerrado" };
  await prisma.$transaction(async (tx) => {
    await tx.ajusteRentabilidad.updateMany({ where: { mes, anulado: false }, data: { anulado: true } });
    await tx.cierreRentabilidad.delete({ where: { id: c.id } });
    await auditar({ usuarioId, operacion: "REABRIR", modulo: "rentabilidad-flota", registroId: c.id, antes: { mes, cerradoEn: c.cerradoEn, datos: c.datos }, despues: { motivo: motivo.trim() } }, tx);
  });
  return { ok: true as const };
}

const claveDif = (i: Pick<ItemRF, "equipoId" | "linea">) => `${i.equipoId ?? ""}|${i.linea}`;
/**
 * Diferencias entre la foto de un mes cerrado (más sus ajustes) y lo que da hoy con los movimientos actuales
 * (algo cargado, corregido o anulado después del cierre), por equipo y línea.
 */
export async function diferenciasCierre(mes: string) {
  const c = await prisma.cierreRentabilidad.findUnique({ where: { mes } });
  if (!c) return [];
  const foto = c.datos as unknown as MesFlota;
  const [vivo, ajustes] = await Promise.all([mesFlotaEnVivo(mes), prisma.ajusteRentabilidad.findMany({ where: { mes, anulado: false } })]);
  const suma = new Map<string, Decimal>();
  const acum = (k: string, v: Decimal) => suma.set(k, (suma.get(k) ?? new Decimal(0)).add(v));
  for (const i of vivo.items) acum(claveDif(i), dec(i.importe));
  for (const i of foto.items) acum(claveDif(i), dec(i.importe).neg());
  for (const a of ajustes) acum(claveDif({ equipoId: a.equipoId, linea: a.linea as ItemRF["linea"] }), dec(a.importe).neg());
  return [...suma].filter(([, v]) => !v.isZero()).map(([k, v]) => { const [eq, linea] = k.split("|"); return { equipoId: eq ? Number(eq) : null, linea: linea as ItemRF["linea"], diferencia: v }; });
}

/** Registra las diferencias posteriores al cierre como ajustes del mes cerrado (la foto no se toca). */
export async function registrarDiferencias(mes: string, usuarioId: number) {
  const dif = await diferenciasCierre(mes);
  if (!dif.length) return { ok: true as const, cantidad: 0 };
  await prisma.$transaction(async (tx) => {
    for (const d of dif) {
      const a = await tx.ajusteRentabilidad.create({ data: { mes, equipoId: d.equipoId, seccion: SECCION_DE[d.linea], linea: d.linea, importe: d.diferencia.toFixed(2), motivo: "Movimientos cargados o corregidos después del cierre", origen: "DIFERENCIA_CIERRE", usuarioId } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "rentabilidad-flota", registroId: a.id, despues: a }, tx);
    }
  });
  return { ok: true as const, cantidad: dif.length };
}

/** Ajuste manual sobre un mes cerrado (con signo: + suma a la línea). */
export async function crearAjuste(d: { mes: string; equipoId: number | null; linea: string; importe: string; motivo: string }, usuarioId: number) {
  const e: Record<string, string> = {};
  if (!MES.test(d.mes)) e.mes = "Mes inválido";
  else if (!(await prisma.cierreRentabilidad.findUnique({ where: { mes: d.mes } }))) e.mes = "Los ajustes se registran sobre meses cerrados (un mes abierto se corrige en su movimiento de origen)";
  if (!esLinea(d.linea)) e.linea = "Elegí la línea";
  const imp = parsearNumero(d.importe);
  if (imp === null || imp.isZero()) e.importe = "Importe distinto de cero (negativo resta)";
  if (!d.motivo.trim()) e.motivo = "Obligatorio";
  if (Object.keys(e).length) return { ok: false as const, errores: e };
  const a = await prisma.$transaction(async (tx) => {
    const a = await tx.ajusteRentabilidad.create({ data: { mes: d.mes, equipoId: d.equipoId, seccion: SECCION_DE[d.linea as ItemRF["linea"]], linea: d.linea, importe: imp!.toFixed(2), motivo: d.motivo.trim().slice(0, 300), usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "rentabilidad-flota", registroId: a.id, despues: a }, tx);
    return a;
  });
  return { ok: true as const, id: a.id };
}

export async function anularAjuste(id: number, usuarioId: number) {
  const a = await prisma.ajusteRentabilidad.findUnique({ where: { id } });
  if (!a || a.anulado) return;
  await prisma.$transaction(async (tx) => {
    await tx.ajusteRentabilidad.update({ where: { id }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "rentabilidad-flota", registroId: id, antes: a }, tx);
  });
}

// ─── Gastos compartidos y generales de flota ───

export interface DatosGastoCompartido { fecha: string; categoriaId: string; descripcion: string; importe: string; alcance: string; criterio: string; equipos: { equipoId: number; porcentaje?: string }[]; numeroFactura?: string; observaciones?: string }

export async function guardarGastoCompartido(d: DatosGastoCompartido, usuarioId: number) {
  const e: Record<string, string> = {};
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? new Date(`${d.fecha}T00:00:00Z`) : null;
  if (!fecha || isNaN(fecha.getTime())) e.fecha = "Fecha inválida";
  const cat = /^\d+$/.test(d.categoriaId) ? await prisma.categoriaGastoFlota.findUnique({ where: { id: Number(d.categoriaId) } }) : null;
  if (!cat) e.categoriaId = "Elegí la categoría";
  if (!d.descripcion.trim()) e.descripcion = "Obligatorio";
  const imp = parsearNumero(d.importe);
  if (imp === null || imp.lte(0)) e.importe = "Importe mayor a cero";
  const alcance = d.alcance === "GENERAL" ? "GENERAL" : "COMPARTIDO";
  const criterio = CRITERIOS_REPARTO.some(([c]) => c === d.criterio) ? (d.criterio as CriterioReparto) : null;
  const equipos = [...new Map(d.equipos.map((x) => [x.equipoId, x])).values()];
  if (alcance === "COMPARTIDO") {
    if (!criterio) e.criterio = "Elegí cómo se reparte";
    if (equipos.length < 2) e.equipos = "Elegí al menos dos equipos (si es de uno solo, cargalo como gasto del equipo)";
    const validos = await prisma.equipo.count({ where: { id: { in: equipos.map((x) => x.equipoId) }, categoria: { in: ["CAMION", "ACOPLADO"] } } });
    if (validos !== equipos.length) e.equipos = "Hay equipos inválidos";
    if (criterio === "MANUAL") {
      const ps = equipos.map((x) => parsearNumero(x.porcentaje ?? ""));
      if (ps.some((p) => p === null || p.lt(0))) e.equipos = "Indicá el porcentaje de cada equipo";
      else if (!ps.reduce<Decimal>((a, p) => a.add(p!), new Decimal(0)).eq(100)) e.equipos = "Los porcentajes tienen que sumar 100";
    }
  }
  if (Object.keys(e).length) return { ok: false as const, errores: e };
  const g = await prisma.$transaction(async (tx) => {
    const g = await tx.gastoCompartidoFlota.create({
      data: {
        fecha: fecha!, categoria: cat!.codigo, categoriaId: cat!.id, descripcion: d.descripcion.trim().slice(0, 300), importe: imp!.toFixed(2), alcance, criterio: alcance === "COMPARTIDO" ? criterio : null,
        numeroFactura: d.numeroFactura?.trim() || null, observaciones: d.observaciones?.trim() || null, usuarioId,
        equipos: alcance === "COMPARTIDO" ? { create: equipos.map((x) => ({ equipoId: x.equipoId, porcentaje: criterio === "MANUAL" ? parsearNumero(x.porcentaje ?? "")!.toFixed(4) : null })) } : undefined,
      },
      include: { equipos: true },
    });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos-compartidos-flota", registroId: g.id, despues: g }, tx);
    return g;
  });
  return { ok: true as const, id: g.id };
}

export async function anularGastoCompartido(id: number, usuarioId: number) {
  const g = await prisma.gastoCompartidoFlota.findUnique({ where: { id }, include: { equipos: true } });
  if (!g || !g.activo) return;
  await prisma.$transaction(async (tx) => {
    await tx.gastoCompartidoFlota.update({ where: { id }, data: { activo: false } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "gastos-compartidos-flota", registroId: id, antes: g }, tx);
  });
}

// ─── Historial tractor + acoplado ───

const dia = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
/**
 * Registra el cambio de un equipo (unidad): cierra las asociaciones vigentes del tractor y del acoplado el día
 * anterior y abre la nueva desde hoy. Si no cambió nada (mismo tractor y acoplado, sigue activa), no hace nada.
 */
export async function sincronizarAsignacion(tx: Tx, antes: { camionId: number; acopladoId: number | null; activo: boolean } | null, despues: { camionId: number; acopladoId: number | null; activo: boolean; nombre?: string }, usuarioId: number, fecha = new Date()) {
  const mismo = antes && antes.camionId === despues.camionId && antes.acopladoId === despues.acopladoId && antes.activo === despues.activo;
  if (mismo) return;
  const hoy = dia(fecha), ayer = new Date(hoy.getTime() - 86400000);
  const involucrados = [antes?.camionId, despues.camionId].filter((x): x is number => !!x);
  const acoplados = [antes?.acopladoId, despues.acopladoId].filter((x): x is number => !!x);
  const vigentes = await tx.asignacionEquipo.findMany({ where: { activo: true, hasta: null, OR: [{ camionId: { in: involucrados } }, ...(acoplados.length ? [{ acopladoId: { in: acoplados } }] : [])] } });
  for (const v of vigentes) {
    // Si se abrió hoy mismo, se reemplaza (no queda un tramo de cero días)
    if (v.desde.getTime() >= hoy.getTime()) await tx.asignacionEquipo.update({ where: { id: v.id }, data: { activo: false } });
    else await tx.asignacionEquipo.update({ where: { id: v.id }, data: { hasta: ayer } });
  }
  if (despues.activo) await tx.asignacionEquipo.create({ data: { camionId: despues.camionId, acopladoId: despues.acopladoId, desde: hoy, origen: "UNIDAD", observaciones: despues.nombre ? `Equipo ${despues.nombre}` : null, usuarioId } });
}

export const _test = { dia };
export type { MesFlota };
