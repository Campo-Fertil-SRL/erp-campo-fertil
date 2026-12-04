// FB-309: orden de carga (desde Turnos / cupos). Al guardarla se crea el viaje con su número: fecha, campo (origen y
// grano propio de ese campo), destino, cereal, transporte (propio: equipo y chofer; tercero: fletero, chofer y patente
// a mano) y el turno (hora y N°); los kilos de origen se completan en el viaje. El viaje queda «a completar» (cliente, tarifas…): el cliente es uno
// provisorio y al editar el viaje hay que elegir el real.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { guardarViaje, cambiarEstadoViaje } from "./servicio";
import { numeroViaje } from "./calculos";
import { cuitValido, normalizarPatente, patenteValida } from "../validaciones";
import { CLIENTE_A_COMPLETAR, TIPOS_EQUIPO_ORDEN } from "./ordenCargaTipos";
export { CLIENTE_A_COMPLETAR, TIPOS_EQUIPO_ORDEN };

export async function clienteACompletar() {
  return (await prisma.cliente.findFirst({ where: { razonSocial: CLIENTE_A_COMPLETAR } })) ?? prisma.cliente.create({ data: { razonSocial: CLIENTE_A_COMPLETAR, observaciones: "Cliente provisorio de los viajes creados desde una orden de carga. No usar." } });
}
export const numeroOrden = (n: number) => `OC-${String(n).padStart(5, "0")}`;

export interface EntradaOrden {
  fecha?: string; campoId?: string; contratista?: string; productoId?: string; tipoTransporte?: string;
  unidadId?: string; choferId?: string; transportistaId?: string; choferTexto?: string; patente?: string; acoplado?: string; choferCuil?: string;
  tipoEquipo?: string; destinoId?: string; hora?: string; turno?: string; observaciones?: string;
}
type Errores = Record<string, string>;
const id = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);

export async function crearOrdenCarga(x: EntradaOrden, usuarioId: number): Promise<{ ok: true; ordenId: number; numero: number; viajeId: number; viaje: string } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "")) e.fecha = "Elegí la fecha";
  const campoId = id(x.campoId), productoId = id(x.productoId), destinoId = id(x.destinoId);
  if (!campoId) e.campoId = "Elegí el campo";
  if (!productoId) e.productoId = "Elegí el cereal";
  if (!destinoId) e.destinoId = "Elegí el destino";
  const tipoTransporte = x.tipoTransporte === "CONTRATADO" ? "CONTRATADO" : x.tipoTransporte === "PROPIO" ? "PROPIO" : null;
  if (!tipoTransporte) e.tipoTransporte = "Elegí si el transporte es propio o de tercero";
  const tipoEquipo = x.tipoEquipo && x.tipoEquipo in TIPOS_EQUIPO_ORDEN ? x.tipoEquipo : null;
  if (!tipoEquipo) e.tipoEquipo = "Elegí el tipo (batea, equipo o vulcano)";
  const hora = (x.hora ?? "").trim();
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) e.hora = "Hora inválida (HH:MM)";
  const turnoTxt = (x.turno ?? "").trim();
  const turno = turnoTxt ? Number(turnoTxt) : null;
  if (turnoTxt && (!/^\d{1,4}$/.test(turnoTxt) || turno! < 1)) e.turno = "El turno es un número (1, 2, 3…)";
  const unidadId = tipoTransporte === "PROPIO" ? id(x.unidadId) : null;
  let choferId = tipoTransporte === "PROPIO" ? id(x.choferId) : null;
  const transportistaId = tipoTransporte === "CONTRATADO" ? id(x.transportistaId) : null;
  if (tipoTransporte === "CONTRATADO" && !transportistaId) e.transportistaId = "Elegí el transporte (fletero)";
  const patente = tipoTransporte === "CONTRATADO" ? normalizarPatente(x.patente ?? "").slice(0, 12) || null : null;
  if (patente && !patenteValida(patente)) e.patente = "Patente inválida";
  const choferTexto = tipoTransporte === "CONTRATADO" ? (x.choferTexto ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || null : null;
  // FB-313: acoplado y CUIL del chofer del fletero
  const acoplado = tipoTransporte === "CONTRATADO" ? normalizarPatente(x.acoplado ?? "").slice(0, 12) || null : null;
  if (acoplado && !patenteValida(acoplado)) e.acoplado = "Dominio del acoplado inválido";
  const choferCuil = tipoTransporte === "CONTRATADO" ? (x.choferCuil ?? "").replace(/\D/g, "").slice(0, 11) || null : null;
  if (choferCuil && !cuitValido(choferCuil)) e.choferCuil = "CUIL inválido";
  if (Object.keys(e).length) return { ok: false, errores: e };

  const fecha = new Date(`${x.fecha}T00:00:00Z`);
  const campo = await prisma.campo.findFirst({ where: { id: campoId!, activo: true } });
  if (!campo) return { ok: false, errores: { campoId: "Campo inválido" } };
  if (unidadId && !choferId) choferId = (await prisma.unidad.findUnique({ where: { id: unidadId } }))?.choferId ?? null; // el chofer habitual del equipo
  // El campo es el origen del viaje: el lugar con su nombre (si no existe, se crea para completar la ficha)
  const origen = (await prisma.lugar.findFirst({ where: { nombre: { equals: campo.nombre, mode: "insensitive" } } })) ?? (await prisma.lugar.create({ data: { nombre: campo.nombre, revisar: true, observaciones: "Creado desde una orden de carga (campo)" } }));
  if (origen.id === destinoId) return { ok: false, errores: { destinoId: "El destino tiene que ser distinto del campo" } };
  if (turno) {
    const otro = await prisma.viaje.findFirst({ where: { fecha, origenId: origen.id, turnoNumero: turno, estado: { not: "CANCELADO" } } });
    if (otro) return { ok: false, errores: { turno: `El turno ${turno} ya lo tiene el viaje ${numeroViaje(otro.numero)} en ese campo ese día` } };
  }
  const cliente = await clienteACompletar();
  const r = await guardarViaje({
    fecha: x.fecha!, clienteId: String(cliente.id), origenId: String(origen.id), destinoId: String(destinoId), productoId: String(productoId),
    toneladas: "", tipoTransporte: tipoTransporte!, // FB-309: los kilos de origen se completan en el viaje
    unidadId: unidadId ? String(unidadId) : "", choferId: choferId ? String(choferId) : "", transportistaId: transportistaId ? String(transportistaId) : "",
    fleteroDominio: patente ?? "", fleteroAcoplado: acoplado ?? "", fleteroChofer: choferTexto ?? "", fleteroChoferCuil: choferCuil ?? "",
    observaciones: [`Creado desde la orden de carga. Falta completar: cliente, kilos de origen y tarifas.`, x.observaciones?.trim()].filter(Boolean).join("\n"),
  }, null, usuarioId);
  if (!r.ok) return { ok: false, errores: r.errores };
  try {
    const orden = await prisma.$transaction(async (tx) => {
      const v = await tx.viaje.update({ where: { id: r.id }, data: { aCompletar: true, mercaderiaPropia: true, campoId: campo.id, turnoFecha: turno || hora ? fecha : null, turnoNumero: turno, turnoHora: hora || null } });
      const o = await tx.ordenCarga.create({ data: {
        fecha, campoId: campo.id, contratista: (x.contratista ?? "").trim().slice(0, 120) || null, productoId: productoId!, tipoTransporte: tipoTransporte!, unidadId, choferId, transportistaId, choferTexto, patente, acoplado, choferCuil,
        tipoEquipo: tipoEquipo!, destinoId: destinoId!, hora: hora || null, turno, viajeId: v.id, observaciones: (x.observaciones ?? "").trim().slice(0, 1000) || null, usuarioId,
      } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", registroId: v.id, despues: { ordenCarga: o } }, tx);
      return { o, v };
    });
    return { ok: true, ordenId: orden.o.id, numero: orden.o.numero, viajeId: orden.v.id, viaje: numeroViaje(orden.v.numero) };
  } catch (err) {
    await cambiarEstadoViaje(r.id, "CANCELADO", usuarioId).catch(() => null); // no dejar el viaje suelto
    return { ok: false, errores: { _: `No se pudo guardar la orden: ${(err as Error).message}` } };
  }
}

/** Anula la orden y su viaje (si el viaje no avanzó: sin liquidar ni facturar). */
export async function anularOrdenCarga(ordenId: number, usuarioId: number) {
  const o = await prisma.ordenCarga.findUnique({ where: { id: ordenId }, include: { viaje: true } });
  if (!o || o.anulada) return { ok: false as const, error: "La orden no existe o ya está anulada" };
  if (o.viaje && (o.viaje.liquidacionId || o.viaje.facturaId)) return { ok: false as const, error: "El viaje ya está liquidado o facturado: no se puede anular" };
  if (o.viaje && o.viaje.estado !== "CANCELADO") await cambiarEstadoViaje(o.viaje.id, "CANCELADO", usuarioId);
  await prisma.ordenCarga.update({ where: { id: ordenId }, data: { anulada: true } });
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "viajes", registroId: o.viajeId ?? undefined, antes: { ordenCarga: o.numero } });
  return { ok: true as const };
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/**
 * FB-317: qué cereales tiene cultivados cada campo (siembras sembradas o en cosecha, de campañas no cerradas), para
 * ofrecer en la orden de carga solo los campos con el cereal que se va a cargar. El cultivo se vincula con el producto
 * de carga por «producto de carga» del cultivo o, si no lo tiene, por el nombre.
 */
export async function cerealesPorCampo(): Promise<Record<string, string[]>> {
  const [siembras, productos] = await Promise.all([
    prisma.siembra.findMany({
      where: { activo: true, estado: { in: ["SEMBRADA", "COSECHADA"] }, campania: { estado: { not: "CERRADA" } }, lote: { activo: true } },
      select: { lote: { select: { campoId: true } }, cultivo: { select: { nombre: true, productoCargaId: true } } },
    }),
    prisma.productoCarga.findMany({ select: { id: true, nombre: true } }),
  ]);
  const porNombre = new Map(productos.map((p) => [sinTildes(p.nombre), p.id]));
  const r: Record<string, Set<string>> = {};
  for (const s of siembras) {
    const prod = s.cultivo.productoCargaId ?? porNombre.get(sinTildes(s.cultivo.nombre));
    if (!prod) continue;
    (r[String(s.lote.campoId)] ??= new Set()).add(String(prod));
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [...v]]));
}
