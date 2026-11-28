// FB-295: calendario mensual: vencimientos que ya están en el sistema (según los permisos de cada uno) y eventos
// cargados a mano. Los vencimientos se muestran todos los del mes, sin los umbrales de aviso de las alertas.
import { prisma } from "./db";
import { parsearNumero } from "./validaciones";
import { auditar } from "./auditoria";
import { tienePermiso } from "./auth-core";
import { ultimosPorServicio } from "./flota/mantenimiento";
import { CATEGORIA_A_SLUG } from "./flota/estados";
import { separarEmails } from "./mail";

export interface ItemCalendario {
  dia: string; // AAAA-MM-DD
  tipo: "EVENTO" | "VENCIMIENTO";
  origen: string; // Evento, Documentación, Licencia, …
  titulo: string;
  detalle?: string | null;
  hora?: string | null;
  href?: string | null;
  eventoId?: number;
  vencido: boolean;
  /** FB-296: lo que hay que pagar (eventos de pago y facturas de flete) y si ya se pagó */
  importe?: number | null;
  moneda?: "ARS" | "USD";
  pagado?: boolean;
  /** FB-297: si el evento se repite (texto: «cada mes», …) y si avisa por mail */
  repite?: string | null;
  aviso?: string | null;
}

// ── FB-297: repetición ──
export const REPETICIONES = { SEMANAL: "cada semana", MENSUAL: "cada mes", ANUAL: "cada año" } as const;
export type Repeticion = keyof typeof REPETICIONES;
const DIA = 86400000;
const finDeMes = (a: number, m: number) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
/** La n-ésima fecha de un evento (n = 0 es la original). Mensual/anual: si el día no existe en ese mes, el último. */
export function enesimaFecha(base: Date, rep: Repeticion, n: number) {
  if (rep === "SEMANAL") return new Date(base.getTime() + n * 7 * DIA);
  const a = base.getUTCFullYear(), m = base.getUTCMonth(), d = base.getUTCDate();
  const ma = rep === "MENSUAL" ? m + n : m, aa = rep === "ANUAL" ? a + n : a;
  const x = new Date(Date.UTC(aa, ma, 1));
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), Math.min(d, finDeMes(x.getUTCFullYear(), x.getUTCMonth()))));
}
/** Fechas del evento dentro de [desde, hasta). */
export function fechasEvento(e: { fecha: Date; repetir: string | null; repetirHasta: Date | null }, desde: Date, hasta: Date): Date[] {
  const rep = e.repetir && e.repetir in REPETICIONES ? (e.repetir as Repeticion) : null;
  if (!rep) return e.fecha >= desde && e.fecha < hasta ? [e.fecha] : [];
  const fin = e.repetirHasta && e.repetirHasta.getTime() + DIA < hasta.getTime() ? new Date(e.repetirHasta.getTime() + DIA) : hasta;
  const out: Date[] = [];
  // Salto directo cerca de «desde» para no recorrer años de repeticiones
  let n = Math.max(0, rep === "SEMANAL" ? Math.floor((desde.getTime() - e.fecha.getTime()) / (7 * DIA)) - 1
    : rep === "MENSUAL" ? (desde.getUTCFullYear() - e.fecha.getUTCFullYear()) * 12 + desde.getUTCMonth() - e.fecha.getUTCMonth() - 1
    : desde.getUTCFullYear() - e.fecha.getUTCFullYear() - 1);
  for (let i = 0; i < 1000; i++, n++) {
    const f = enesimaFecha(e.fecha, rep, n);
    if (f >= fin) break;
    if (f >= desde) out.push(f);
  }
  return out;
}
export const textoAviso = (dias: number | null | undefined) => (dias == null ? null : dias === 0 ? "aviso por mail el mismo día" : `aviso por mail ${dias} día${dias > 1 ? "s" : ""} antes`);

/** FB-296: total por pagar (lo que tiene importe y no está pagado), en pesos y en dólares. */
export function porPagar(items: ItemCalendario[]) {
  const t = { ars: 0, usd: 0, cantidad: 0 };
  for (const x of items) if (x.importe && !x.pagado) { if (x.moneda === "USD") t.usd += x.importe; else t.ars += x.importe; t.cantidad++; }
  t.ars = Math.round(t.ars * 100) / 100; t.usd = Math.round(t.usd * 100) / 100;
  return t;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const mesValido = (m?: string | null) => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : new Date().toISOString().slice(0, 7));
export function rangoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  return { desde: new Date(Date.UTC(a, m - 1, 1)), hasta: new Date(Date.UTC(a, m, 1)) }; // [desde, hasta)
}

type U = { permisos: string[] };

export async function itemsDelMes(mes: string, u: U, hoy = new Date()): Promise<ItemCalendario[]> {
  const { desde, hasta } = rangoMes(mes);
  const enMes = { gte: desde, lt: hasta };
  const hoyIso = hoy.toISOString().slice(0, 10);
  const items: ItemCalendario[] = [];
  const venc = (d: Date, origen: string, titulo: string, detalle: string | null, href: string | null, importe: number | null = null) =>
    items.push({ dia: iso(d), tipo: "VENCIMIENTO", origen, titulo, detalle, href, vencido: iso(d) < hoyIso, importe, moneda: "ARS", pagado: false });
  const tareas: Promise<void>[] = [];
  const puede = (p: string) => tienePermiso(u, p);

  tareas.push((async () => {
    // FB-297: los que se repiten aparecen en cada fecha; el «pagado» de cada fecha está en ocurrencias_evento
    const eventos = await prisma.eventoCalendario.findMany({
      where: { anulado: false, OR: [{ fecha: enMes }, { repetir: { not: null }, fecha: { lt: hasta }, OR: [{ repetirHasta: null }, { repetirHasta: { gte: desde } }] }] },
      include: { ocurrencias: { where: { fecha: enMes } } }, orderBy: [{ fecha: "asc" }, { hora: "asc" }, { id: "asc" }],
    });
    for (const e of eventos) for (const f of fechasEvento(e, desde, hasta)) {
      const pagado = e.repetir ? !!e.ocurrencias.find((o) => o.fecha.getTime() === f.getTime())?.pagado : e.pagado;
      items.push({ dia: iso(f), tipo: "EVENTO", origen: e.importe ? "Pago" : "Evento", titulo: e.titulo, detalle: e.descripcion, hora: e.hora, eventoId: e.id, vencido: !!e.importe && !pagado && iso(f) < hoyIso, importe: e.importe ? Number(e.importe) : null, moneda: e.moneda === "USD" ? "USD" : "ARS", pagado,
        repite: e.repetir ? REPETICIONES[e.repetir as Repeticion] ?? null : null, aviso: textoAviso(e.avisoDias) });
    }
  })());
  if (puede("documentacion.ver")) tareas.push((async () => {
    // Solo el documento más reciente de cada tipo por equipo / chofer (renovar = cargar uno nuevo)
    const docs = await prisma.documento.findMany({ where: { activo: true }, include: { tipoDocumento: true, equipo: true, chofer: true }, orderBy: { vencimiento: "desc" } });
    const vistos = new Set<string>();
    for (const x of docs) {
      const k = `${x.tipoDocumentoId}|${x.equipoId}|${x.choferId}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      if (!x.vencimiento || x.vencimiento < desde || x.vencimiento >= hasta) continue;
      const quien = x.equipo ? `${x.equipo.interno}${x.equipo.patente ? ` (${x.equipo.patente})` : ""}` : x.chofer ? `${x.chofer.apellido}, ${x.chofer.nombre}` : "Empresa";
      venc(x.vencimiento, "Documentación", `${x.tipoDocumento.nombre} · ${quien}`, x.numero ? `N° ${x.numero}` : null, `/documentos/${x.id}`);
    }
  })());
  if (puede("choferes.ver")) tareas.push((async () => {
    for (const c of await prisma.chofer.findMany({ where: { activo: true, licenciaVencimiento: enMes } }))
      venc(c.licenciaVencimiento!, "Licencia", `Licencia de ${c.apellido}, ${c.nombre}`, c.licenciaCategoria ? `Categoría ${c.licenciaCategoria}` : null, `/choferes/${c.id}`);
  })());
  if (puede("campos.ver")) tareas.push((async () => {
    for (const k of await prisma.contratoArrendamiento.findMany({ where: { activo: true, vencimiento: enMes, campo: { activo: true } }, include: { campo: { select: { nombre: true } } } }))
      venc(k.vencimiento!, "Contrato de campo", `Contrato del campo ${k.campo.nombre}`, k.arrendador ?? null, `/campos/${k.campoId}#contratos`);
  })());
  if (puede("stock.ver")) tareas.push((async () => {
    for (const m of await prisma.movimientoStock.findMany({ where: { tipo: "INGRESO", vencimiento: enMes, articulo: { activo: true } }, include: { articulo: true } }))
      venc(m.vencimiento!, "Insumo", m.articulo.nombre, m.loteProveedor ? `Lote ${m.loteProveedor}` : null, `/stock?articulo=${m.articuloId}`);
  })());
  if (puede("mantenimiento.ver")) tareas.push((async () => {
    for (const m of await ultimosPorServicio()) {
      if (!m.proximaFecha || m.proximaFecha < desde || m.proximaFecha >= hasta) continue;
      venc(m.proximaFecha, "Service", `${m.servicio} · ${m.equipo.interno}`, null, `/${CATEGORIA_A_SLUG[m.equipo.categoria]}/${m.equipoId}`);
    }
  })());
  if (puede("planta.ver")) tareas.push((async () => {
    for (const c of await prisma.contratoCereal.findMany({ where: { anulado: false, entregaHasta: enMes }, include: { comprador: { select: { razonSocial: true } }, producto: { select: { nombre: true } } } }))
      venc(c.entregaHasta!, "Entrega de contrato", `Contrato ${c.numero} · ${c.producto.nombre}`, `${c.comprador.razonSocial} · fecha límite de entrega`, `/planta/contratos/${c.id}`);
    for (const e of await prisma.egresoPlanta.findMany({ where: { anulado: false, vtoFacturaFlete: enMes }, select: { id: true, numero: true, facturaFlete: true, vtoFacturaFlete: true, transporte: true, totalFlete: true, otrosFlete: true } }))
      venc(e.vtoFacturaFlete!, "Factura de flete", `Flete del egreso E-${String(e.numero).padStart(5, "0")}${e.transporte ? ` · ${e.transporte}` : ""}`, e.facturaFlete ? `Factura ${e.facturaFlete}` : null, `/planta/egresos/${e.id}`, Number(e.totalFlete ?? 0) + Number(e.otrosFlete ?? 0) || null);
  })());
  await Promise.all(tareas);
  return items.sort((a, b) => a.dia.localeCompare(b.dia) || (a.tipo === b.tipo ? 0 : a.tipo === "EVENTO" ? -1 : 1) || (a.hora ?? "").localeCompare(b.hora ?? "") || a.titulo.localeCompare(b.titulo));
}

export interface EntradaEvento { fecha?: string; hora?: string; titulo?: string; descripcion?: string; importe?: string; moneda?: string; pagado?: string; repetir?: string; repetirHasta?: string; avisoDias?: string; avisoEmails?: string }

function validar(x: EntradaEvento) {
  const errores: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "") || Number.isNaN(new Date(`${x.fecha}T00:00:00Z`).getTime())) errores.fecha = "Elegí la fecha";
  const hora = (x.hora ?? "").trim();
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) errores.hora = "Hora inválida (HH:MM)";
  const titulo = (x.titulo ?? "").trim();
  if (!titulo) errores.titulo = "Escribí qué es";
  else if (titulo.length > 120) errores.titulo = "Hasta 120 caracteres";
  // FB-296: importe opcional (si tiene importe, es un pago)
  const impTxt = (x.importe ?? "").trim();
  const imp = impTxt ? parsearNumero(impTxt) : null;
  if (impTxt && (!imp || imp === "NaN" || Number(imp) <= 0 || Number(imp) > 1e13)) errores.importe = "Importe inválido";
  // FB-297: repetición y aviso por mail
  const repetir = x.repetir && x.repetir in REPETICIONES ? x.repetir : null;
  const hastaTxt = repetir ? (x.repetirHasta ?? "").trim() : "";
  const repetirHasta = hastaTxt ? new Date(`${hastaTxt}T00:00:00Z`) : null;
  if (hastaTxt && (!/^\d{4}-\d{2}-\d{2}$/.test(hastaTxt) || Number.isNaN(repetirHasta!.getTime()))) errores.repetirHasta = "Fecha «hasta» inválida";
  else if (repetirHasta && !errores.fecha && repetirHasta < new Date(`${x.fecha}T00:00:00Z`)) errores.repetirHasta = "«Hasta» no puede ser antes de la fecha";
  const diasTxt = (x.avisoDias ?? "").trim();
  const avisoDias = diasTxt === "" ? null : Number(diasTxt);
  if (avisoDias !== null && (!Number.isInteger(avisoDias) || avisoDias < 0 || avisoDias > 60)) errores.avisoDias = "Días de aviso inválidos (0 a 60)";
  const mails = separarEmails(x.avisoEmails);
  if (avisoDias !== null && mails.invalidos.length) errores.avisoEmails = `Mail inválido: ${mails.invalidos[0]}`;
  else if (avisoDias !== null && !mails.validos.length) errores.avisoEmails = "Poné al menos un mail para el aviso";
  return { errores, datos: { repetir, repetirHasta, avisoDias, avisoEmails: avisoDias !== null ? mails.validos.join(", ") : null, fecha: new Date(`${x.fecha}T00:00:00Z`), hora: hora || null, titulo, descripcion: (x.descripcion ?? "").trim().slice(0, 1000) || null,
    importe: impTxt && imp && imp !== "NaN" ? imp : null, moneda: x.moneda === "USD" ? "USD" : "ARS", pagado: !repetir && !!impTxt && (x.pagado === "1" || x.pagado === "on") } };
}

export async function guardarEvento(x: EntradaEvento, id: number | null, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Record<string, string> }> {
  const { errores, datos } = validar(x);
  if (Object.keys(errores).length) return { ok: false, errores };
  if (id) {
    const antes = await prisma.eventoCalendario.findUnique({ where: { id } });
    if (!antes || antes.anulado) return { ok: false, errores: { _: "El evento no existe o está anulado" } };
    const e = await prisma.eventoCalendario.update({ where: { id }, data: datos });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "calendario", registroId: id, antes, despues: e });
    return { ok: true, id };
  }
  const e = await prisma.eventoCalendario.create({ data: { ...datos, usuarioId } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "calendario", registroId: e.id, despues: e });
  return { ok: true, id: e.id };
}

export async function anularEvento(id: number, usuarioId: number) {
  const e = await prisma.eventoCalendario.findUnique({ where: { id } });
  if (!e || e.anulado) return { ok: false as const, error: "El evento no existe o ya está anulado" };
  await prisma.eventoCalendario.update({ where: { id }, data: { anulado: true } });
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "calendario", registroId: id, antes: e });
  return { ok: true as const, fecha: iso(e.fecha) };
}

/** FB-302: mover un evento cargado a mano a otro día (arrastrándolo en la grilla). Los que se repiten, desde «Editar». */
export async function moverEvento(id: number, fecha: string, usuarioId: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(new Date(`${fecha}T00:00:00Z`).getTime())) return { ok: false as const, error: "Fecha inválida" };
  const e = await prisma.eventoCalendario.findUnique({ where: { id } });
  if (!e || e.anulado) return { ok: false as const, error: "El evento no existe o está anulado" };
  if (e.repetir) return { ok: false as const, error: "Este evento se repite: cambiale la fecha desde «Editar»." };
  const nueva = new Date(`${fecha}T00:00:00Z`);
  if (nueva.getTime() === e.fecha.getTime()) return { ok: true as const };
  await prisma.eventoCalendario.update({ where: { id }, data: { fecha: nueva } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "calendario", registroId: id, antes: { fecha: iso(e.fecha) }, despues: { fecha } });
  return { ok: true as const };
}

/** FB-296: marcar un pago como pagado (o volverlo a pendiente). FB-297: si se repite, solo esa fecha. */
export async function marcarPagado(id: number, pagado: boolean, usuarioId: number, fecha?: string) {
  const e = await prisma.eventoCalendario.findUnique({ where: { id } });
  if (!e || e.anulado || !e.importe) return { ok: false as const, error: "No es un pago del calendario" };
  if (!e.repetir) {
    await prisma.eventoCalendario.update({ where: { id }, data: { pagado } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "calendario", registroId: id, antes: { pagado: e.pagado }, despues: { pagado } });
    return { ok: true as const, fecha: iso(e.fecha) };
  }
  const f = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? new Date(`${fecha}T00:00:00Z`) : null;
  if (!f || !fechasEvento(e, f, new Date(f.getTime() + DIA)).length) return { ok: false as const, error: "Esa fecha no corresponde a este pago" };
  await prisma.ocurrenciaEvento.upsert({ where: { eventoId_fecha: { eventoId: id, fecha: f } }, update: { pagado }, create: { eventoId: id, fecha: f, pagado } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "calendario", registroId: id, despues: { fecha: iso(f), pagado } });
  return { ok: true as const, fecha: iso(f) };
}
