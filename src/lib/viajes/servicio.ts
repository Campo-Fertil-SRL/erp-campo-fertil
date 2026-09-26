// Servicio de viajes: alta/edición con snapshot de tarifa y comisión, estados con
// historial y sincronización automática del estado de camión y acoplado, retornos y gastos.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar, diferencias } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { sincronizarEstadoEquipo } from "../flota/estados";
import {
  ESTADOS_ACTIVOS, ESTADOS_CERRADOS, calcularImporte, comisionViaje, infoEstado, numeroViaje, puedeTransicionar, resolverReglaComision, resolverTarifa, type EstadoViaje,
} from "./calculos";

export type Errores = Record<string, string>;
export type Resultado = { ok: true; id: number } | { ok: false; errores: Errores };

export interface EntradaViaje {
  fecha: string;
  clienteId: string;
  origenId: string;
  destinoId: string;
  productoId?: string;
  toneladas?: string;
  camionId?: string;
  acopladoId?: string;
  choferId?: string;
  kmEstimados?: string;
  kmReales?: string;
  kmCargados?: string;
  kmVacios?: string;
  importeManual?: string; // si viene, reemplaza al importe calculado por tarifa
  observaciones?: string;
  viajeIdaId?: string;
  cosechaId?: string;
  tipoTransporte?: string; // PROPIO | CONTRATADO
  transportistaId?: string;
}

type Datos = {
  fecha: Date;
  clienteId: number;
  origenId: number;
  destinoId: number;
  productoId: number | null;
  toneladas: string | null;
  camionId: number | null;
  acopladoId: number | null;
  choferId: number | null;
  kmEstimados: number | null;
  kmReales: number | null;
  kmCargados: number | null;
  kmVacios: number | null;
  importeManual: string | null;
  observaciones: string | null;
  viajeIdaId: number | null;
  cosechaId: number | null;
  tipoTransporte: string;
  transportistaId: number | null;
};

function entero(v: string | undefined, campo: string, e: Errores, req = false): number | null {
  const t = (v ?? "").trim();
  if (!t) {
    if (req) e[campo] = "Campo obligatorio";
    return null;
  }
  const n = parsearNumero(t);
  if (n === null || n === "NaN" || !/^\d+$/.test(n)) {
    e[campo] = "Debe ser un número entero positivo";
    return null;
  }
  return Number(n);
}

function decimal(v: string | undefined, campo: string, e: Errores): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const n = parsearNumero(t);
  if (n === null || n === "NaN" || Number(n) < 0) {
    e[campo] = "Número inválido";
    return null;
  }
  return n;
}

export function parsearViaje(x: EntradaViaje): { datos: Datos; errores: Errores } {
  const e: Errores = {};
  let fecha = new Date(NaN);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "")) e.fecha = "Fecha obligatoria";
  else fecha = new Date(`${x.fecha}T00:00:00.000Z`);
  const datos: Datos = {
    fecha,
    clienteId: entero(x.clienteId, "clienteId", e, true) ?? 0,
    origenId: entero(x.origenId, "origenId", e, true) ?? 0,
    destinoId: entero(x.destinoId, "destinoId", e, true) ?? 0,
    productoId: entero(x.productoId, "productoId", e),
    toneladas: decimal(x.toneladas, "toneladas", e),
    camionId: entero(x.camionId, "camionId", e),
    acopladoId: entero(x.acopladoId, "acopladoId", e),
    choferId: entero(x.choferId, "choferId", e),
    kmEstimados: entero(x.kmEstimados, "kmEstimados", e),
    kmReales: entero(x.kmReales, "kmReales", e),
    kmCargados: entero(x.kmCargados, "kmCargados", e),
    kmVacios: entero(x.kmVacios, "kmVacios", e),
    importeManual: decimal(x.importeManual, "importeManual", e),
    observaciones: (x.observaciones ?? "").trim().slice(0, 2000) || null,
    viajeIdaId: entero(x.viajeIdaId, "viajeIdaId", e),
    cosechaId: entero(x.cosechaId, "cosechaId", e),
    tipoTransporte: x.tipoTransporte === "CONTRATADO" ? "CONTRATADO" : "PROPIO",
    transportistaId: entero(x.transportistaId, "transportistaId", e),
  };
  if (datos.tipoTransporte === "CONTRATADO") {
    if (!datos.transportistaId) e.transportistaId = "Elegí el transportista contratado";
    datos.camionId = null;
    datos.acopladoId = null;
    datos.choferId = null;
  } else datos.transportistaId = null;
  if (datos.origenId && datos.origenId === datos.destinoId) e.destinoId = "El destino debe ser distinto del origen";
  if (datos.toneladas && Number(datos.toneladas) > 80) e.toneladas = "Revisá las toneladas (máximo 80 t)";
  const { kmReales: r, kmCargados: c, kmVacios: v } = datos;
  if (r !== null && c !== null && v !== null && c + v !== r) e.kmVacios = `Cargados + vacíos (${c + v}) debe coincidir con km reales (${r})`;
  if (r !== null && c !== null && c > r) e.kmCargados = "No puede superar los km reales";
  return { datos, errores: e };
}

async function validarReferencias(tx: Tx, d: Datos, viajeId: number | null, e: Errores) {
  // Dentro de una transacción las consultas van en secuencia (una conexión no admite consultas en paralelo).
  const cliente = await tx.cliente.findFirst({ where: { id: d.clienteId, activo: true } });
  const origen = await tx.lugar.findFirst({ where: { id: d.origenId, activo: true } });
  const destino = await tx.lugar.findFirst({ where: { id: d.destinoId, activo: true }, include: { zona: true } });
  if (d.clienteId && !cliente) e.clienteId = "Cliente inválido o inactivo";
  if (d.origenId && !origen) e.origenId = "Origen inválido o inactivo";
  if (d.destinoId && !destino) e.destinoId = "Destino inválido o inactivo";
  if (d.productoId && !(await tx.productoCarga.findFirst({ where: { id: d.productoId, activo: true } }))) e.productoId = "Producto inválido";
  if (d.camionId && !(await tx.equipo.findFirst({ where: { id: d.camionId, categoria: "CAMION", activo: true } }))) e.camionId = "Camión inválido o inactivo";
  if (d.acopladoId && !(await tx.equipo.findFirst({ where: { id: d.acopladoId, categoria: "ACOPLADO", activo: true } }))) e.acopladoId = "Acoplado inválido o inactivo";
  const chofer = d.choferId ? await tx.chofer.findFirst({ where: { id: d.choferId, activo: true } }) : null;
  if (d.choferId && !chofer) e.choferId = "Chofer inválido o inactivo";
  else if (chofer && chofer.estado !== "ACTIVO") e.choferId = "El chofer no está en estado Activo";

  // Un camión, acoplado o chofer no puede estar en dos viajes en curso a la vez.
  const ocupado = async (campo: "camionId" | "acopladoId" | "choferId", id: number | null) => {
    if (!id) return;
    const otro = await tx.viaje.findFirst({ where: { [campo]: id, estado: { in: ESTADOS_ACTIVOS }, ...(viajeId ? { id: { not: viajeId } } : {}) } });
    if (otro) e[campo] = `Ya está asignado al viaje ${numeroViaje(otro.numero)} en curso`;
  };
  await ocupado("camionId", d.camionId);
  await ocupado("acopladoId", d.acopladoId);
  await ocupado("choferId", d.choferId);

  if (d.cosechaId && !(await tx.cosecha.findFirst({ where: { id: d.cosechaId, activo: true } }))) e.cosechaId = "Cosecha inválida";
  if (d.transportistaId && !(await tx.proveedor.findFirst({ where: { id: d.transportistaId, activo: true } }))) e.transportistaId = "Transportista inválido";
  if (d.viajeIdaId) {
    const ida = await tx.viaje.findUnique({ where: { id: d.viajeIdaId }, include: { viajeRetorno: true } });
    if (!ida) e.viajeIdaId = "Viaje de ida inexistente";
    else if (ida.viajeRetorno && ida.viajeRetorno.id !== viajeId) e.viajeIdaId = `El viaje ${numeroViaje(ida.numero)} ya tiene retorno`;
    else if (ida.viajeIdaId) e.viajeIdaId = "Un viaje de retorno no puede tener a su vez retorno";
    else if (ida.id === viajeId) e.viajeIdaId = "Un viaje no puede ser su propio retorno";
  }
  return { destino, chofer };
}

/** Busca la tarifa aplicable. Exportada para la cotización en pantalla. */
export async function buscarTarifa(tx: Tx | typeof prisma, d: { clienteId: number; origenId: number; destinoId: number; productoId: number | null; fecha: Date }) {
  const destino = await tx.lugar.findUnique({ where: { id: d.destinoId } });
  const candidatas = await tx.tarifa.findMany({ where: { activo: true, vigenciaDesde: { lte: d.fecha } } });
  return resolverTarifa(candidatas, { ...d, zonaDestinoId: destino?.zonaId ?? null });
}

export async function guardarViaje(entrada: EntradaViaje, id: number | null, usuarioId: number): Promise<Resultado> {
  const { datos, errores } = parsearViaje(entrada);
  if (Object.keys(errores).length) return { ok: false, errores };

  return prisma.$transaction(async (tx) => {
    const actual = id ? await tx.viaje.findUnique({ where: { id } }) : null;
    if (id && !actual) return { ok: false as const, errores: { _: "Viaje inexistente" } };
    if (actual && ESTADOS_CERRADOS.includes(actual.estado as EstadoViaje))
      return { ok: false as const, errores: { _: "El viaje está cerrado (finalizado o cancelado): no se puede modificar" } };
    if (actual && actual.estado !== "PENDIENTE" && datos.tipoTransporte === "PROPIO" && (!datos.camionId || !datos.choferId))
      return { ok: false as const, errores: { _: "Un viaje asignado debe tener camión y chofer" } };

    const e: Errores = {};
    const { destino, chofer } = await validarReferencias(tx, datos, id, e);
    if (Object.keys(e).length) return { ok: false as const, errores: e };

    // Tarifa: se vuelve a resolver solo si cambió algo que la determina; si no, se conserva el snapshot.
    const cambiaCriterio =
      !actual || !actual.tarifaModalidad ||
      actual.clienteId !== datos.clienteId || actual.origenId !== datos.origenId || actual.destinoId !== datos.destinoId ||
      actual.productoId !== datos.productoId || actual.fecha.getTime() !== datos.fecha.getTime();
    let tarifaId = actual?.tarifaId ?? null;
    let tarifaModalidad = actual?.tarifaModalidad ?? null;
    let tarifaValor: string | null = actual?.tarifaValor?.toString() ?? null;
    if (cambiaCriterio) {
      const t = await buscarTarifa(tx, datos);
      tarifaId = t?.id ?? null;
      tarifaModalidad = t?.modalidad ?? null;
      tarifaValor = t ? t.valor.toString() : null;
    }
    const importe = datos.importeManual !== null
      ? new Decimal(datos.importeManual)
      : calcularImporte(tarifaModalidad, tarifaValor, { toneladas: datos.toneladas, kmCargados: datos.kmCargados, kmEstimados: datos.kmEstimados });

    // Comisión del chofer: al asignarlo se toma la regla vigente más específica (o el % de su ficha) y se
    // guarda en el viaje (snapshot). Si el chofer no cambia, se conserva aunque la regla cambie después.
    let comisionReglaId = actual?.comisionReglaId ?? null;
    let comisionBase = actual?.comisionBase ?? (actual?.comisionPorcentaje ? "FACTURACION" : null);
    let comisionValor: string | null = actual?.comisionValor?.toString() ?? actual?.comisionPorcentaje?.toString() ?? null;
    if (datos.tipoTransporte === "CONTRATADO" || !datos.choferId) {
      comisionReglaId = null;
      comisionBase = null;
      comisionValor = null;
    } else if (!actual || actual.choferId !== datos.choferId || !comisionBase) {
      const reglas = await tx.reglaComisionChofer.findMany({ where: { activo: true, vigenciaDesde: { lte: datos.fecha } } });
      const r = resolverReglaComision(reglas, { choferId: datos.choferId, clienteId: datos.clienteId, productoId: datos.productoId, zonaId: destino?.zonaId ?? null, km: datos.kmEstimados, fecha: datos.fecha });
      comisionReglaId = r?.id ?? null;
      comisionBase = r?.base ?? (chofer?.porcentajeComision ? "FACTURACION" : null);
      comisionValor = r ? r.valor.toString() : chofer?.porcentajeComision?.toString() ?? null;
    }
    const comisionImporte = comisionViaje(comisionBase, comisionValor, { importe, toneladas: datos.toneladas, kmCargados: datos.kmCargados, kmReales: datos.kmReales, kmEstimados: datos.kmEstimados });
    const comisionPorcentaje = comisionBase === "FACTURACION" ? comisionValor : null;

    const asignado = datos.tipoTransporte === "CONTRATADO" ? !!datos.transportistaId : !!(datos.camionId && datos.choferId);
    const estado = actual?.estado ?? (asignado ? "ASIGNADO" : "PENDIENTE");
    const retornoEstado = datos.viajeIdaId ? "NO_APLICA" : actual?.retornoEstado ?? (destino?.zona.requiereRetorno ? "PENDIENTE" : "NO_APLICA");

    const data = {
      fecha: datos.fecha, clienteId: datos.clienteId, origenId: datos.origenId, destinoId: datos.destinoId, productoId: datos.productoId,
      toneladas: datos.toneladas, camionId: datos.camionId, acopladoId: datos.acopladoId, choferId: datos.choferId,
      kmEstimados: datos.kmEstimados, kmReales: datos.kmReales, kmCargados: datos.kmCargados, kmVacios: datos.kmVacios,
      tarifaId, tarifaModalidad, tarifaValor, importeManual: datos.importeManual !== null, importe: importe.toString(),
      comisionPorcentaje, comisionImporte: comisionImporte.toString(), comisionReglaId, comisionBase, comisionValor,
      observaciones: datos.observaciones, viajeIdaId: datos.viajeIdaId, retornoEstado, estado,
      cosechaId: datos.cosechaId, tipoTransporte: datos.tipoTransporte, transportistaId: datos.transportistaId,
    };

    const viaje = actual ? await tx.viaje.update({ where: { id: actual.id }, data }) : await tx.viaje.create({ data });

    if (!actual) {
      await tx.historialEstadoViaje.create({ data: { viajeId: viaje.id, estado, usuarioId, observacion: "Alta del viaje" } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", registroId: viaje.id, despues: viaje }, tx);
    } else {
      const dif = diferencias(actual, viaje);
      if (dif.hayCambios) await auditar({ usuarioId, operacion: "EDITAR", modulo: "viajes", registroId: viaje.id, antes: dif.antes, despues: dif.despues }, tx);
    }
    // Retorno: la ida queda con retorno confirmado; si se desvinculó, vuelve a pendiente.
    if (datos.viajeIdaId) await tx.viaje.update({ where: { id: datos.viajeIdaId }, data: { retornoEstado: "CONFIRMADO" } });
    if (actual?.viajeIdaId && actual.viajeIdaId !== datos.viajeIdaId) await tx.viaje.update({ where: { id: actual.viajeIdaId }, data: { retornoEstado: "PENDIENTE" } });

    // Estado de los equipos acorde al viaje
    const nombreEq = infoEstado(estado).estadoEquipo;
    if (nombreEq && !actual) {
      for (const eq of [viaje.camionId, viaje.acopladoId]) if (eq) await sincronizarEstadoEquipo(tx, eq, nombreEq, `Viaje ${numeroViaje(viaje.numero)}`, usuarioId);
    }
    return { ok: true as const, id: viaje.id };
  });
}

export interface DatosCambioEstado {
  observacion?: string | null;
  kmReales?: number | null;
  toneladas?: string | null;
}

export async function cambiarEstadoViaje(id: number, nuevo: string, usuarioId: number, extra: DatosCambioEstado = {}) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.viaje.findUnique({ where: { id } });
    if (!v) throw new Error("Viaje inexistente");
    if (!puedeTransicionar(v.estado, nuevo)) throw new Error(`No se puede pasar de "${infoEstado(v.estado).nombre}" a "${infoEstado(nuevo).nombre}"`);
    if (nuevo !== "CANCELADO" && v.tipoTransporte === "PROPIO" && (!v.camionId || !v.choferId)) throw new Error("Asigná camión y chofer antes de avanzar el viaje");
    if (nuevo !== "CANCELADO" && v.tipoTransporte === "CONTRATADO" && !v.transportistaId) throw new Error("Asigná el transportista antes de avanzar el viaje");

    const data: Record<string, unknown> = { estado: nuevo };
    if (extra.kmReales !== undefined && extra.kmReales !== null) data.kmReales = extra.kmReales;
    if (extra.toneladas) data.toneladas = extra.toneladas;
    const toneladas = (data.toneladas as string | undefined) ?? v.toneladas?.toString() ?? null;
    const kmReales = (data.kmReales as number | undefined) ?? v.kmReales;
    if (nuevo === "FINALIZADO") {
      if (!toneladas || Number(toneladas) <= 0) throw new Error("Para finalizar el viaje informá las toneladas");
      if (!kmReales) throw new Error("Para finalizar el viaje informá los km reales");
    }
    // Si cambiaron toneladas o km, se recalculan importe y comisión con los snapshots (nunca con la tarifa o regla actual).
    if (data.toneladas || data.kmReales) {
      const imp = data.toneladas && !v.importeManual
        ? calcularImporte(v.tarifaModalidad, v.tarifaValor?.toString() ?? null, { toneladas, kmCargados: v.kmCargados, kmEstimados: v.kmEstimados })
        : new Decimal(v.importe.toString());
      if (data.toneladas && !v.importeManual) data.importe = imp.toString();
      const base = v.comisionBase ?? (v.comisionPorcentaje ? "FACTURACION" : null);
      const valor = v.comisionValor?.toString() ?? v.comisionPorcentaje?.toString() ?? null;
      data.comisionImporte = comisionViaje(base, valor, { importe: imp, toneladas, kmCargados: v.kmCargados, kmReales, kmEstimados: v.kmEstimados }).toString();
    }
    await tx.viaje.update({ where: { id }, data });
    await tx.historialEstadoViaje.create({ data: { viajeId: id, estado: nuevo, usuarioId, observacion: extra.observacion?.slice(0, 500) || null } });
    await auditar({ usuarioId, operacion: "CAMBIO_ESTADO", modulo: "viajes", registroId: id, antes: { estado: v.estado }, despues: { estado: nuevo, ...(extra.observacion ? { observacion: extra.observacion } : {}) } }, tx);

    const nombreEq = infoEstado(nuevo).estadoEquipo;
    if (nombreEq) {
      for (const eq of [v.camionId, v.acopladoId]) if (eq) await sincronizarEstadoEquipo(tx, eq, nombreEq, `Viaje ${numeroViaje(v.numero)}: ${infoEstado(nuevo).nombre}`, usuarioId);
    }
    // Un retorno cancelado deja a la ida nuevamente con retorno pendiente.
    if (nuevo === "CANCELADO" && v.viajeIdaId) {
      await tx.viaje.update({ where: { id: v.viajeIdaId }, data: { retornoEstado: "PENDIENTE" } });
      await tx.viaje.update({ where: { id }, data: { viajeIdaId: null } });
    }
  });
}

/** Marca manualmente el retorno de un viaje de ida (vacío / sin retorno / pendiente). */
export async function marcarRetorno(idaId: number, estado: "VACIO" | "SIN_RETORNO" | "PENDIENTE", kmVacios: number | null, usuarioId: number) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.viaje.findUnique({ where: { id: idaId }, include: { viajeRetorno: true } });
    if (!v) throw new Error("Viaje inexistente");
    if (v.viajeIdaId) throw new Error("Este viaje ya es un retorno");
    if (v.viajeRetorno) throw new Error("El viaje ya tiene un retorno cargado; cancelalo primero si corresponde");
    // El regreso vacío se registra como km vacíos del circuito, guardados en la ida.
    await tx.viaje.update({ where: { id: idaId }, data: { retornoEstado: estado, kmVaciosRegreso: estado === "VACIO" ? kmVacios : null } });
    await auditar({ usuarioId, operacion: "RETORNO", modulo: "viajes", registroId: idaId, antes: { retornoEstado: v.retornoEstado }, despues: { retornoEstado: estado, kmVacios } }, tx);
  });
}

export async function agregarGasto(viajeId: number, g: { tipo: string; descripcion: string; importe: string; fecha: string }, usuarioId: number): Promise<Errores | null> {
  const e: Errores = {};
  if (!["PEAJE", "VIATICO", "OTRO"].includes(g.tipo)) e.tipo = "Tipo inválido";
  const imp = parsearNumero(g.importe);
  if (!imp || imp === "NaN" || Number(imp) <= 0) e.importe = "Importe inválido";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.fecha)) e.fecha = "Fecha inválida";
  if (Object.keys(e).length) return e;
  const v = await prisma.viaje.findUnique({ where: { id: viajeId } });
  if (!v) return { _: "Viaje inexistente" };
  if (v.estado === "CANCELADO") return { _: "El viaje está cancelado" };
  await prisma.$transaction(async (tx) => {
    const gasto = await tx.gastoViaje.create({ data: { viajeId, tipo: g.tipo, descripcion: g.descripcion.trim().slice(0, 300) || null, importe: imp!, fecha: new Date(`${g.fecha}T00:00:00Z`), usuarioId } });
    await auditar({ usuarioId, operacion: "GASTO", modulo: "viajes", registroId: viajeId, despues: { gasto: gasto.id, tipo: g.tipo, importe: imp } }, tx);
  });
  return null;
}

/** Los gastos nunca se borran: se anulan (queda el registro y la auditoría). */
export async function anularGasto(gastoId: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const g = await tx.gastoViaje.findUniqueOrThrow({ where: { id: gastoId } });
    if (g.anulado) return;
    await tx.gastoViaje.update({ where: { id: gastoId }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR_GASTO", modulo: "viajes", registroId: g.viajeId, antes: { gasto: gastoId, importe: g.importe.toString() }, despues: { anulado: true } }, tx);
  });
}
