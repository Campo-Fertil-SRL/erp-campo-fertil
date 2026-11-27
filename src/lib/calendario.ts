// FB-295: calendario mensual: vencimientos que ya están en el sistema (según los permisos de cada uno) y eventos
// cargados a mano. Los vencimientos se muestran todos los del mes, sin los umbrales de aviso de las alertas.
import { prisma } from "./db";
import { auditar } from "./auditoria";
import { tienePermiso } from "./auth-core";
import { ultimosPorServicio } from "./flota/mantenimiento";
import { CATEGORIA_A_SLUG } from "./flota/estados";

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
  const venc = (d: Date, origen: string, titulo: string, detalle: string | null, href: string | null) =>
    items.push({ dia: iso(d), tipo: "VENCIMIENTO", origen, titulo, detalle, href, vencido: iso(d) < hoyIso });
  const tareas: Promise<void>[] = [];
  const puede = (p: string) => tienePermiso(u, p);

  tareas.push((async () => {
    for (const e of await prisma.eventoCalendario.findMany({ where: { anulado: false, fecha: enMes }, orderBy: [{ fecha: "asc" }, { hora: "asc" }, { id: "asc" }] }))
      items.push({ dia: iso(e.fecha), tipo: "EVENTO", origen: "Evento", titulo: e.titulo, detalle: e.descripcion, hora: e.hora, eventoId: e.id, vencido: false });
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
    for (const e of await prisma.egresoPlanta.findMany({ where: { anulado: false, vtoFacturaFlete: enMes }, select: { id: true, numero: true, facturaFlete: true, vtoFacturaFlete: true, transporte: true } }))
      venc(e.vtoFacturaFlete!, "Factura de flete", `Flete del egreso E-${String(e.numero).padStart(5, "0")}${e.transporte ? ` · ${e.transporte}` : ""}`, e.facturaFlete ? `Factura ${e.facturaFlete}` : null, `/planta/egresos/${e.id}`);
  })());
  await Promise.all(tareas);
  return items.sort((a, b) => a.dia.localeCompare(b.dia) || (a.tipo === b.tipo ? 0 : a.tipo === "EVENTO" ? -1 : 1) || (a.hora ?? "").localeCompare(b.hora ?? "") || a.titulo.localeCompare(b.titulo));
}

export interface EntradaEvento { fecha?: string; hora?: string; titulo?: string; descripcion?: string }

function validar(x: EntradaEvento) {
  const errores: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "") || Number.isNaN(new Date(`${x.fecha}T00:00:00Z`).getTime())) errores.fecha = "Elegí la fecha";
  const hora = (x.hora ?? "").trim();
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) errores.hora = "Hora inválida (HH:MM)";
  const titulo = (x.titulo ?? "").trim();
  if (!titulo) errores.titulo = "Escribí qué es";
  else if (titulo.length > 120) errores.titulo = "Hasta 120 caracteres";
  return { errores, datos: { fecha: new Date(`${x.fecha}T00:00:00Z`), hora: hora || null, titulo, descripcion: (x.descripcion ?? "").trim().slice(0, 1000) || null } };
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
