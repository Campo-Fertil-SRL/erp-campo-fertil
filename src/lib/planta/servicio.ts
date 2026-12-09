// Ingresos a planta (FB-160): alta, edición y anulación (todo auditado), precios de servicios y stock.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { parametroNumero } from "../viajes/consultas";
import { calcularIngreso, ESTADOS_SERVICIO, OPERACIONES, ESTADO_INTERNO, mermaPropuesta, puntosHumedad } from "./calculos";
import { reglasDe, reglasMermaCereal } from "./consultas";
import { numeroEgreso } from "./egresos";

export type Errores = Record<string, string>;
export const numeroIngreso = (n: number) => `I-${String(n).padStart(5, "0")}`;

export interface EntradaIngreso {
  fecha: string; fechaCartaPorte?: string; localidad?: string; romaneo?: string; cartaPorte?: string; ctg?: string;
  productoId: string; productorId: string; operacion: string;
  campoId?: string; campoTexto?: string; loteId?: string; campaniaId?: string;
  viajeId?: string; transporte?: string; chofer?: string; patente?: string; directo?: string;
  kgDeclarado?: string; kgConMermaDeclarado?: string; mermaDeclarada?: string;
  kgSinMerma: string; mermaKg?: string; humedad?: string; humedadFinal?: string; ph?: string; factor?: string;
  siloId?: string; observaciones?: string;
  precioParitaria?: string; precioSecado?: string; precioFumigacion?: string; precioInhibidor?: string; tipoCambio?: string;
  estadoServicios?: string; numeroFactura?: string; obsServicios?: string;
}

const txt = (v: string | undefined, max = 200) => (v ?? "").trim().slice(0, max) || null;
const fechaDe = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);

function numero(v: string | undefined, campo: string, e: Errores, o: { entero?: boolean; min?: number; max?: number; req?: string } = {}): number | null {
  const p = parsearNumero(v ?? "");
  if (p === null) { if (o.req) e[campo] = o.req; return null; }
  if (p === "NaN" || (o.entero && !/^-?\d+(\.0+)?$/.test(p))) { e[campo] = o.entero ? "Número entero (sin decimales)" : "Número inválido"; return null; }
  const n = Number(p);
  if (o.min !== undefined && n < o.min) { e[campo] = `Mínimo ${o.min}`; return null; }
  if (o.max !== undefined && n > o.max) { e[campo] = `Máximo ${o.max.toLocaleString("es-AR")}`; return null; }
  return n;
}
const id = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);

/**
 * Precio que se propone para cada servicio en una fecha (FB-173: historial «desde»): para Campo Fértil (cliente
 * interno) el suyo si lo tiene; para un tercero, el general (el de cada tercero se ajusta al facturar, FB-163).
 */
export async function preciosPara(productorId: number | null = null, db: Tx | typeof prisma = prisma, fecha: Date = new Date()) {
  const interno = productorId ? !!(await db.cliente.findUnique({ where: { id: productorId }, select: { interno: true } }))?.interno : false;
  const filas = await db.precioServicioPlanta.findMany({ where: { desde: { lte: fecha }, OR: [{ clienteId: null }, ...(interno ? [{ clienteId: productorId }] : [])] }, orderBy: { desde: "desc" } });
  const de = (s: string) => (filas.find((f) => f.servicio === s && f.clienteId !== null) ?? filas.find((f) => f.servicio === s && f.clienteId === null))?.precioUsd.toString() ?? null;
  return { PARITARIA: de("PARITARIA"), SECADO: de("SECADO"), FUMIGACION: de("FUMIGACION"), INHIBIDOR: de("INHIBIDOR") };
}

export async function guardarIngreso(x: EntradaIngreso, ingresoId: number | null, usuarioId: number) {
  const e: Errores = {};
  const fecha = fechaDe(x.fecha);
  if (!fecha) e.fecha = "Fecha inválida";
  else if (fecha.getTime() > Date.now() + 86400000) e.fecha = "No puede ser futura";
  if (x.fechaCartaPorte && !fechaDe(x.fechaCartaPorte)) e.fechaCartaPorte = "Fecha inválida";
  const productoId = id(x.productoId), productorId = id(x.productorId);
  if (!productoId) e.productoId = "Elegí el cereal";
  if (!productorId) e.productorId = "Elegí el productor";
  if (!OPERACIONES.some(([k]) => k === x.operacion)) e.operacion = "Elegí de quién es el cereal";
  const directo = x.directo === "1" || x.directo === "on" || x.directo === "true";
  const kgSinMerma = numero(x.kgSinMerma, "kgSinMerma", e, { entero: true, min: 1, max: 80000, req: "Cargá los kilos sin merma" });
  // FB-208: sin merma cargada se propone la del cereal (tabla de humedad + volátil + manipuleo + zaranda); la escrita manda
  const mermaEscrita = numero(x.mermaKg, "mermaKg", e, { entero: true, min: 0, max: 80000 });
  const kgDeclarado = numero(x.kgDeclarado, "kgDeclarado", e, { entero: true, min: 0, max: 80000 });
  const kgConMermaDeclarado = numero(x.kgConMermaDeclarado, "kgConMermaDeclarado", e, { entero: true, min: 0, max: 80000 });
  const mermaDeclarada = numero(x.mermaDeclarada, "mermaDeclarada", e, { entero: true, min: 0, max: 80000 });
  const humedad = numero(x.humedad, "humedad", e, { min: 0, max: 40 });
  const humedadFinal = numero(x.humedadFinal, "humedadFinal", e, { min: 0, max: 40 });
  const mermaKg = mermaEscrita ?? mermaPropuesta(kgSinMerma ?? 0, humedad, humedadFinal, puntosHumedad(humedad, humedadFinal), productoId ? await reglasMermaCereal(productoId) : null).kg;
  if (kgSinMerma !== null && mermaKg > kgSinMerma) e.mermaKg = "No puede superar los kilos sin merma";
  if (humedad !== null && humedadFinal !== null && humedadFinal > humedad) e.humedadFinal = "No puede ser mayor que la humedad de entrada";
  const ph = numero(x.ph, "ph", e, { min: 0, max: 200 });
  const factor = numero(x.factor, "factor", e, { min: 0, max: 200 });
  const precios = { precioParitaria: numero(x.precioParitaria, "precioParitaria", e, { min: 0, max: 10000 }), precioSecado: numero(x.precioSecado, "precioSecado", e, { min: 0, max: 10000 }), precioFumigacion: numero(x.precioFumigacion, "precioFumigacion", e, { min: 0, max: 10000 }), precioInhibidor: numero(x.precioInhibidor, "precioInhibidor", e, { min: 0, max: 10000 }) };
  let tipoCambio = numero(x.tipoCambio, "tipoCambio", e, { min: 0.0001, max: 1e7 });
  // FB-177: sin dólar cargado se toma el BNA divisa venta del último día anterior a la fecha del ingreso (en general, el
  // del día anterior). Solo el divisa BNA (FB-192: se sacó el BCRA A 3500)
  if (tipoCambio === null && !e.tipoCambio && fecha) {
    const d = await prisma.cotizacion.findFirst({ where: { tipo: "DOLAR_DIVISA", fecha: { lt: fecha } }, orderBy: { fecha: "desc" } });
    if (d) tipoCambio = Number(d.valor.toString());
  }
  if (x.estadoServicios && !ESTADOS_SERVICIO.some(([k]) => k === x.estadoServicios)) e.estadoServicios = "Estado inválido";
  const siloId = directo ? null : id(x.siloId);
  const viajeId = id(x.viajeId);
  const alicuota = await parametroNumero("IVA_SERVICIOS_PLANTA", 21);
  const c = calcularIngreso({ kgSinMerma: kgSinMerma ?? 0, mermaKg, humedad, humedadFinal, ...precios, tipoCambio, alicuotaIva: alicuota });
  if (c.totalUsd.gt(0) && !tipoCambio) e.tipoCambio = "No hay dólar divisa BNA anterior a la fecha del ingreso en Cotizaciones: escribí el dólar para pasar los servicios a pesos";
  if (precios.precioSecado && c.puntos === null) e.humedadFinal = "Para cobrar el secado cargá la humedad de entrada y a cuánto se dejó";
  if (Object.keys(e).length) return { ok: false as const, errores: e };

  return prisma.$transaction(async (tx) => {
    const actual = ingresoId ? await tx.ingresoPlanta.findUnique({ where: { id: ingresoId } }) : null;
    if (ingresoId && !actual) return { ok: false as const, errores: { _: "Ingreso inexistente" } };
    if (actual?.anulado) return { ok: false as const, errores: { _: "El ingreso está anulado" } };
    if (actual?.cerrado) return { ok: false as const, errores: { _: "El ingreso está cerrado: reabrilo para modificarlo" } }; // FB-230
    const ref: Errores = {};
    if (!(await tx.productoCarga.findFirst({ where: { id: productoId!, activo: true } }))) ref.productoId = "Cereal inválido";
    if (!(await tx.cliente.findFirst({ where: { id: productorId!, OR: [{ activo: true }, { id: actual?.productorId ?? 0 }] } }))) ref.productorId = "Productor inválido";
    if (siloId && !(await tx.siloPlanta.findFirst({ where: { id: siloId, activo: true } }))) ref.siloId = "Silo inválido";
    // FB-164: Campo Fértil (cliente interno) es siempre propio y con su campo; un tercero no es propio ni lleva campo
    const productor = await tx.cliente.findUnique({ where: { id: productorId! }, select: { interno: true } });
    if (productor?.interno) {
      if (x.operacion !== "PROPIO") ref.operacion = "El cereal de Campo Fértil es propio";
      if (!id(x.campoId)) ref.campoId = "Elegí el campo";
    } else if (productor && x.operacion === "PROPIO") ref.operacion = "Para un tercero elegí acopio, compra o canje";
    if (viajeId) {
      const v = await tx.viaje.findUnique({ where: { id: viajeId }, include: { ingresoPlanta: true } });
      if (!v || v.estado === "CANCELADO") ref.viajeId = "Viaje inexistente o anulado";
      else if (v.productoId !== productoId) ref.viajeId = "El viaje es de otro cereal";
      else if (!v.vaAPlanta && v.id !== actual?.viajeId) ref.viajeId = "El viaje no está marcado «Ingreso en planta»: marcalo en el viaje";
      else if (v.ingresoPlanta && v.ingresoPlanta.id !== ingresoId && !v.ingresoPlanta.anulado) ref.viajeId = `Ese viaje ya tiene el ingreso ${numeroIngreso(v.ingresoPlanta.numero)}`;
    }
    if (Object.keys(ref).length) return { ok: false as const, errores: ref };
    const data = {
      fecha: fecha!, fechaCartaPorte: fechaDe(x.fechaCartaPorte), localidad: txt(x.localidad), romaneo: txt(x.romaneo, 40), cartaPorte: txt(x.cartaPorte, 40), ctg: txt(x.ctg, 40),
      productoId: productoId!, productorId: productorId!, operacion: x.operacion,
      ...(x.operacion === "PROPIO" ? { campoId: id(x.campoId), loteId: id(x.loteId), campaniaId: id(x.campaniaId) } : { campoId: null, loteId: null, campaniaId: null }),
      viajeId, transporte: viajeId ? null : txt(x.transporte), chofer: viajeId ? null : txt(x.chofer), patente: viajeId ? null : txt(x.patente, 20), directo,
      kgDeclarado, kgConMermaDeclarado, mermaDeclarada,
      kgSinMerma: kgSinMerma!, mermaKg, kgConMerma: c.kgConMerma,
      humedad: humedad?.toString() ?? null, humedadFinal: humedadFinal?.toString() ?? null, puntos: c.puntos?.toString() ?? null,
      ph: ph?.toString() ?? null, factor: factor?.toString() ?? null, siloId, observaciones: txt(x.observaciones, 2000),
      precioParitaria: precios.precioParitaria?.toString() ?? null, precioSecado: precios.precioSecado?.toString() ?? null, precioFumigacion: precios.precioFumigacion?.toString() ?? null, precioInhibidor: precios.precioInhibidor?.toString() ?? null,
      usdParitaria: c.usdParitaria.toString(), usdSecado: c.usdSecado.toString(), usdFumigacion: c.usdFumigacion.toString(), usdInhibidor: c.usdInhibidor.toString(), totalUsd: c.totalUsd.toString(),
      tipoCambio: tipoCambio?.toString() ?? null, netoServicios: c.neto.toString(), ivaServicios: c.iva.toString(), totalServicios: c.total.toString(),
      // FB-165: el estado y la factura se manejan en Servicios a productores; lo propio no se factura (gasto del campo)
      estadoServicios: x.operacion === "PROPIO" ? ESTADO_INTERNO : x.estadoServicios || (actual && actual.estadoServicios !== ESTADO_INTERNO ? actual.estadoServicios : "PENDIENTE"),
      numeroFactura: x.operacion === "PROPIO" ? null : x.numeroFactura !== undefined ? txt(x.numeroFactura, 40) : actual?.numeroFactura ?? null, obsServicios: txt(x.obsServicios, 1000), usuarioId,
    };
    const g = actual ? await tx.ingresoPlanta.update({ where: { id: actual.id }, data }) : await tx.ingresoPlanta.create({ data });
    await auditar({ usuarioId, operacion: actual ? "EDITAR" : "CREAR", modulo: "planta", registroId: g.id, antes: actual, despues: g }, tx);
    const aviso = await sincronizarCosecha(tx, g.id);
    return { ok: true as const, id: g.id, numero: g.numero, aviso };
  });
}

/**
 * FB-201: la cosecha sale del ingreso a planta (también del «directo», que no pasa por planta). Un ingreso propio
 * (no anulado) con lote crea o actualiza la cosecha de la siembra de ese cereal en ese lote (y en la campaña, si el
 * ingreso la tiene; si no, la última sembrada hasta la fecha del ingreso). Fecha, toneladas con merma y humedad salen
 * del ingreso; el precio se completa en la cosecha. El destino lo da el egreso, no el ingreso. Si el ingreso deja de
 * corresponder (anulado, de un tercero, sin lote o sin siembra), su cosecha se da de baja. Devuelve un aviso cuando
 * un ingreso propio no encuentra la siembra.
 */
export async function sincronizarCosecha(tx: Tx, ingresoId: number): Promise<string | null> {
  const i = await tx.ingresoPlanta.findUnique({ where: { id: ingresoId }, include: { cosecha: true, producto: { select: { nombre: true } } } });
  if (!i) return null;
  const corresponde = !i.anulado && i.operacion === "PROPIO" && !!(i.loteId || i.campoId);
  const siembra = corresponde ? await siembraDeCosecha(tx, i.loteId, i.campoId, i.productoId, i.producto.nombre, i.campaniaId, i.fecha) : null;
  const actual = i.cosecha;
  if (!siembra) {
    if (actual?.activo) await tx.cosecha.update({ where: { id: actual.id }, data: { activo: false } });
    if (!corresponde) return null;
    const cereal = i.producto.nombre.toLowerCase();
    return i.loteId ? `No hay una siembra de ${cereal} en ese lote: la cosecha no se pudo registrar (cargá la siembra y volvé a guardar el ingreso)`
      : `Elegí el lote: en ese campo no hay una sola siembra de ${cereal} para registrar la cosecha`;
  }
  const toneladas = new Decimal(i.kgConMerma).div(1000).toDecimalPlaces(3);
  const precio = actual?.precioTn ? new Decimal(actual.precioTn.toString()) : null;
  // FB-355: destino: la planta, o (si fue directo al cliente) el comprador del egreso directo con el mismo CTG
  const eg = i.directo && i.ctg ? await tx.egresoPlanta.findFirst({ where: { ctg: i.ctg, directo: true, anulado: false }, include: { comprador: { select: { razonSocial: true } } } }) : null;
  const destino = i.directo ? eg?.comprador?.razonSocial ?? eg?.destino ?? "Entrega directa" : "Planta";
  const datos = { siembraId: siembra, fecha: i.fecha, toneladas: toneladas.toString(), humedad: i.humedad, activo: true, destino: destino.slice(0, 120), ingreso: precio ? toneladas.mul(precio).toDecimalPlaces(2).toString() : "0" };
  if (actual) await tx.cosecha.update({ where: { id: actual.id }, data: datos });
  else await tx.cosecha.create({ data: { ...datos, ingresoPlantaId: i.id, observaciones: `Ingreso a planta ${numeroIngreso(i.numero)}` } });
  // FB-355: si la misma entrega también está como egreso directo, la cosecha es esta (la del egreso se da de baja)
  if (eg) await tx.cosecha.updateMany({ where: { egresoPlantaId: eg.id, activo: true }, data: { activo: false } });
  return null;
}

/**
 * FB-355: la cosecha también sale de un egreso «directo» (del campo al cliente) de cereal propio (titular: la propia
 * empresa) con campo y lote: fecha, toneladas (descargadas o netas) y humedad del egreso; destino, el comprador. Si la
 * misma entrega está cargada como ingreso directo (mismo CTG) con su cosecha, no se duplica: vale la del ingreso.
 */
export async function sincronizarCosechaEgreso(tx: Tx, egresoId: number): Promise<string | null> {
  const g = await tx.egresoPlanta.findUnique({ where: { id: egresoId }, include: { cosecha: true, titular: { select: { interno: true } }, comprador: { select: { razonSocial: true } }, producto: { select: { nombre: true } } } });
  if (!g) return null;
  const actual = g.cosecha;
  const baja = async () => { if (actual?.activo) await tx.cosecha.update({ where: { id: actual.id }, data: { activo: false } }); };
  const corresponde = !g.anulado && g.directo && g.titular.interno && !!(g.loteId || g.campoId);
  if (!corresponde) { await baja(); return null; }
  if (g.ctg) {
    const ing = await tx.ingresoPlanta.findFirst({ where: { ctg: g.ctg, directo: true, anulado: false, cosecha: { activo: true } }, select: { id: true } });
    if (ing) { await baja(); await sincronizarCosecha(tx, ing.id); return null; } // la cosecha es la del ingreso (y toma el comprador)
  }
  const siembra = await siembraDeCosecha(tx, g.loteId, g.campoId, g.productoId, g.producto.nombre, g.campaniaId, g.fecha);
  if (!siembra) {
    await baja();
    const cereal = g.producto.nombre.toLowerCase();
    return g.loteId ? `No hay una siembra de ${cereal} en ese lote: la cosecha no se pudo registrar (cargá la siembra y volvé a guardar el egreso)`
      : `Elegí el lote: en ese campo no hay una sola siembra de ${cereal} para registrar la cosecha`;
  }
  const toneladas = new Decimal(g.kgDescargados ?? g.kgNetos).div(1000).toDecimalPlaces(3);
  const precio = actual?.precioTn ? new Decimal(actual.precioTn.toString()) : null;
  const datos = { siembraId: siembra, fecha: g.fecha, toneladas: toneladas.toString(), humedad: g.humedadDescarga ?? g.humedad, activo: true, destino: (g.comprador?.razonSocial ?? g.destino ?? "Entrega directa").slice(0, 120), ingreso: precio ? toneladas.mul(precio).toDecimalPlaces(2).toString() : "0" };
  if (actual) await tx.cosecha.update({ where: { id: actual.id }, data: datos });
  else await tx.cosecha.create({ data: { ...datos, egresoPlantaId: g.id, observaciones: `Egreso directo ${numeroEgreso(g.numero)}` } });
  return null;
}

/**
 * Siembra a la que va la cosecha (FB-201/203): cereal + campo + lote. El cultivo es el de ese cereal (vinculado al
 * producto, o con el mismo nombre si no se vinculó: «Colza», «Soja 1ra»…). Se prefiere la campaña del ingreso, pero si
 * en esa campaña no hay, vale la de otra. Sin lote, solo si en el campo hay un único lote con ese cultivo.
 */
async function siembraDeCosecha(tx: Tx, loteId: number | null, campoId: number | null, productoId: number, cereal: string, campaniaId: number | null, fecha: Date) {
  const base = {
    activo: true,
    ...(loteId ? { loteId } : { lote: { campoId: campoId! } }),
    cultivo: { OR: [{ productoCargaId: productoId }, { productoCargaId: null, nombre: { startsWith: cereal.trim(), mode: "insensitive" as const } }] },
  };
  for (const w of campaniaId ? [{ ...base, campaniaId }, base] : [base]) {
    const todas = await tx.siembra.findMany({ where: w, select: { id: true, loteId: true, fechaSiembra: true }, orderBy: [{ fechaSiembra: { sort: "desc", nulls: "last" } }, { id: "desc" }] });
    if (!todas.length) continue;
    if (!loteId && new Set(todas.map((s) => s.loteId)).size > 1) return null;
    return (todas.find((s) => !s.fechaSiembra || s.fechaSiembra <= fecha) ?? todas[0]).id;
  }
  return null;
}

/** FB-203: vuelve a revisar la cosecha de todos los ingresos propios (o que ya tenían cosecha). Para los que no la encuentran, dice por qué. */
export async function sincronizarCosechas() {
  const ids = await prisma.ingresoPlanta.findMany({ where: { OR: [{ operacion: "PROPIO", anulado: false }, { cosecha: { isNot: null } }] }, select: { id: true, numero: true }, orderBy: { numero: "asc" } });
  const faltan: string[] = [];
  for (const x of ids) {
    const aviso = await prisma.$transaction((tx) => sincronizarCosecha(tx, x.id));
    if (aviso) faltan.push(`${numeroIngreso(x.numero)}: ${aviso.split(":")[0].replace("Elegí el lote", "sin lote")}`);
  }
  const con = await prisma.cosecha.count({ where: { activo: true, ingresoPlantaId: { not: null } } });
  return { con, faltan };
}

export async function anularIngreso(ingresoId: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo" };
  const i = await prisma.ingresoPlanta.findUnique({ where: { id: ingresoId } });
  if (!i || i.anulado) return { ok: false as const, error: "Ingreso inexistente o ya anulado" };
  if (i.cerrado) return { ok: false as const, error: "El ingreso está cerrado: reabrilo para anularlo" }; // FB-230
  const g = await prisma.$transaction(async (tx) => {
    const g = await tx.ingresoPlanta.update({ where: { id: ingresoId }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 500) } });
    await sincronizarCosecha(tx, ingresoId); // FB-201: su cosecha se da de baja
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: ingresoId, antes: i, despues: g }, tx);
    return g;
  });
  return { ok: true as const };
}

/** Stock de la planta (FB-160): kilos con merma de los ingresos no anulados que entraron a planta (no los «directo»),
 *  por cereal, silo y dueño (propio, o cada tercero que lo tiene en acopio). Con los egresos: `stockConEgresos` (FB-184). */
export async function stockPlanta() {
  const ingresos = await prisma.ingresoPlanta.groupBy({ by: ["productoId", "siloId", "operacion", "productorId"], where: { anulado: false, directo: false }, _sum: { kgConMerma: true }, _count: true });
  const [productos, silos, clientes] = await Promise.all([
    prisma.productoCarga.findMany({ select: { id: true, nombre: true } }),
    prisma.siloPlanta.findMany({ select: { id: true, nombre: true, capacidadKg: true } }),
    prisma.cliente.findMany({ where: { id: { in: [...new Set(ingresos.map((i) => i.productorId))] } }, select: { id: true, razonSocial: true } }),
  ]);
  return ingresos.map((i) => ({
    cereal: productos.find((p) => p.id === i.productoId)?.nombre ?? "—",
    silo: i.siloId ? silos.find((s) => s.id === i.siloId)?.nombre ?? "—" : "Sin silo",
    siloId: i.siloId,
    duenio: i.operacion === "ACOPIO" ? clientes.find((c) => c.id === i.productorId)?.razonSocial ?? "—" : "Propio",
    kg: i._sum.kgConMerma ?? 0, ingresos: i._count,
  }));
}

export { Decimal };

/**
 * FB-163: precio de los servicios al facturar. Recalcula los servicios de los ingresos elegidos con los precios
 * indicados (U$D por tonelada; vacío = deja el que tenía) y, si se indica, el dólar oficial del día. Auditado.
 */
export async function cambiarPreciosServicios(ids: number[], x: { precioParitaria?: string; precioSecado?: string; precioFumigacion?: string; precioInhibidor?: string; tipoCambio?: string }, usuarioId: number) {
  const e: Errores = {};
  const nuevos = {
    precioParitaria: numero(x.precioParitaria, "precioParitaria", e, { min: 0, max: 10000 }), precioSecado: numero(x.precioSecado, "precioSecado", e, { min: 0, max: 10000 }),
    precioFumigacion: numero(x.precioFumigacion, "precioFumigacion", e, { min: 0, max: 10000 }), precioInhibidor: numero(x.precioInhibidor, "precioInhibidor", e, { min: 0, max: 10000 }),
  };
  const tc = numero(x.tipoCambio, "tipoCambio", e, { min: 0.0001, max: 1e7 });
  if (Object.keys(e).length) return { ok: false as const, mensaje: "Hay un precio o un dólar inválido" };
  if (Object.values(nuevos).every((v) => v === null) && tc === null) return { ok: true as const, cambiados: 0 };
  const alicuota = await parametroNumero("IVA_SERVICIOS_PLANTA", 21);
  return prisma.$transaction(async (tx) => {
    const ingresos = await tx.ingresoPlanta.findMany({ where: { id: { in: ids }, anulado: false, cerrado: false, estadoServicios: { not: ESTADO_INTERNO } } });
    for (const i of ingresos) {
      const vale = (n: number | null, actual: { toString(): string } | null) => (n !== null ? n : actual === null ? null : Number(actual.toString()));
      const precios = {
        precioParitaria: vale(nuevos.precioParitaria, i.precioParitaria), precioSecado: vale(nuevos.precioSecado, i.precioSecado),
        precioFumigacion: vale(nuevos.precioFumigacion, i.precioFumigacion), precioInhibidor: vale(nuevos.precioInhibidor, i.precioInhibidor),
      };
      const tipoCambio = tc ?? (i.tipoCambio ? Number(i.tipoCambio.toString()) : null);
      const c = calcularIngreso({ kgSinMerma: i.kgSinMerma, mermaKg: i.mermaKg, humedad: i.humedad ? Number(i.humedad.toString()) : null, humedadFinal: i.humedadFinal ? Number(i.humedadFinal.toString()) : null, ...precios, tipoCambio, alicuotaIva: alicuota });
      const data = {
        precioParitaria: precios.precioParitaria?.toString() ?? null, precioSecado: precios.precioSecado?.toString() ?? null, precioFumigacion: precios.precioFumigacion?.toString() ?? null, precioInhibidor: precios.precioInhibidor?.toString() ?? null,
        usdParitaria: c.usdParitaria.toString(), usdSecado: c.usdSecado.toString(), usdFumigacion: c.usdFumigacion.toString(), usdInhibidor: c.usdInhibidor.toString(), totalUsd: c.totalUsd.toString(),
        tipoCambio: tipoCambio?.toString() ?? null, netoServicios: c.neto.toString(), ivaServicios: c.iva.toString(), totalServicios: c.total.toString(),
      };
      await tx.ingresoPlanta.update({ where: { id: i.id }, data });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, antes: { precioParitaria: i.precioParitaria, precioSecado: i.precioSecado, precioFumigacion: i.precioFumigacion, precioInhibidor: i.precioInhibidor, tipoCambio: i.tipoCambio, totalServicios: i.totalServicios }, despues: { ...data, motivo: "precio al facturar" } }, tx);
    }
    return { ok: true as const, cambiados: ingresos.length };
  });
}

/**
 * FB-193/208: completa la merma (la que se propone para su cereal) de los ingresos ya cargados que la tienen en 0 y
 * tienen humedad cargada (no anulados). No toca los que tienen merma escrita ni los servicios (se calculan sobre los kg sin
 * merma). Auditado, en una transacción. Sin `aplicar`, solo cuenta.
 */
export async function completarMermas(usuarioId: number, aplicar: boolean) {
  const candidatos = await prisma.ingresoPlanta.findMany({ where: { anulado: false, cerrado: false, mermaKg: 0, humedad: { not: null } }, select: { id: true, numero: true, kgSinMerma: true, puntos: true, humedad: true, humedadFinal: true, mermaKg: true, kgConMerma: true, producto: { select: { humedadBase: true, mermaVolatil: true, mermaManipuleo: true, mermaZaranda: true, tablaMermaHumedad: { select: { humedad: true, porcentaje: true } } } } } });
  const cambios = candidatos.map((i) => ({ i, merma: mermaPropuesta(i.kgSinMerma, Number(i.humedad!.toString()), i.humedadFinal === null ? null : Number(i.humedadFinal.toString()), i.puntos ? new Decimal(i.puntos.toString()) : null, reglasDe(i.producto)).kg })).filter((c) => c.merma > 0 && c.merma < c.i.kgSinMerma);
  if (!aplicar) return { cantidad: cambios.length, kg: cambios.reduce((a, c) => a + c.merma, 0) };
  await prisma.$transaction(async (tx) => {
    for (const { i, merma } of cambios) {
      await tx.ingresoPlanta.update({ where: { id: i.id }, data: { mermaKg: merma, kgConMerma: i.kgSinMerma - merma } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, antes: { mermaKg: i.mermaKg, kgConMerma: i.kgConMerma }, despues: { mermaKg: merma, kgConMerma: i.kgSinMerma - merma, motivo: "merma por humedad (FB-193)" } }, tx);
    }
  }, { timeout: 120000 });
  return { cantidad: cambios.length, kg: cambios.reduce((a, c) => a + c.merma, 0) };
}

/**
 * FB-230: cierra o reabre ingresos. Cerrado: no se edita ni se anula, no entra en el recálculo de mermas ni en el
 * cambio de precios de servicios. Auditado.
 */
export async function cerrarIngresos(ids: number[], cerrar: boolean, usuarioId: number) {
  const lista = [...new Set(ids)].filter((x) => Number.isInteger(x) && x > 0);
  if (!lista.length) return 0;
  return prisma.$transaction(async (tx) => {
    const ingresos = await tx.ingresoPlanta.findMany({ where: { id: { in: lista }, anulado: false, cerrado: !cerrar }, select: { id: true } });
    for (const i of ingresos) {
      await tx.ingresoPlanta.update({ where: { id: i.id }, data: { cerrado: cerrar, cerradoEn: cerrar ? new Date() : null } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, antes: { cerrado: !cerrar }, despues: { cerrado: cerrar } }, tx);
    }
    return ingresos.length;
  });
}
