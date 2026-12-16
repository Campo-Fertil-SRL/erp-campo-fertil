// Egresos de planta (FB-184): camión que sale de la planta con cereal (hacia el puerto o el comprador).
// - Sale del stock de un dueño: propio (Campo Fértil, cliente interno) o un tercero que lo tiene en acopio; de uno o
//   varios silos (los kg de los silos suman los kg netos). «Directo»: no pasó por la planta, no descuenta stock.
// - Lo de destino (descargado en puerto, aplicados, calidad) se completa después. El factor depende del análisis de
//   cada camión.
// - Flete (cuando lo paga Campo Fértil): neto = tarifa por tonelada × toneladas (las descargadas en destino; si
//   todavía no están, las netas) + IVA. Más adelante se va a vincular con Transporte (un viaje por egreso).
import { Decimal } from "decimal.js";
import { aplicarSegunCampos } from "./contratos";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { parametroNumero } from "../viajes/consultas";
import { sincronizarCosecha, sincronizarCosechaEgreso } from "./servicio";
import { mermaPropuesta } from "./calculos";
import { reglasDe, reglasMermaCereal } from "./consultas";
import { calcularServicios, guardarServiciosEgreso, leerServicios, preciosComprador, type ServicioEntrada } from "./serviciosComprador";

export type Errores = Record<string, string>;
export const numeroEgreso = (n: number) => `E-${String(n).padStart(5, "0")}`;

export interface EntradaEgreso {
  fecha: string; romaneo?: string; ctg?: string; cartaPorte?: string; contrato?: string;
  /** FB-256: a quién se entrega (comprador) y a qué contrato va lo que sobra */
  compradorId?: string; contratoExcedente?: string;
  productoId: string; titularId: string; directo?: string;
  /** FB-355: egreso directo de cereal propio: campo, lote y campaña de donde sale (genera la cosecha) */
  campoId?: string; loteId?: string; campaniaId?: string;
  chofer?: string; transporte?: string; patente?: string; destino?: string; localidad?: string; remitenteComercial?: string; cupo?: string; entregador?: string;
  kgNetos: string; kgDeclarados?: string; humedad?: string; ph?: string; observaciones?: string;
  kgDescargados?: string; kgAplicados?: string; humedadDescarga?: string; phDescarga?: string; proteina?: string; factor?: string; obsDescarga?: string;
  km?: string; tarifaFlete?: string; otrosFlete?: string; facturaFlete?: string; vtoFacturaFlete?: string;
  /** siloId → kg */
  silos?: Record<string, string>;
  /** FB-424: servicios del comprador de esta CTG (del formulario); sin ellos, al crear se calculan con su lista de precios */
  servicios?: ServicioEntrada[]; serviciosEnviados?: boolean;
}

const txt = (v: string | undefined, max = 120) => (v ?? "").trim().slice(0, max) || null;
const fechaDe = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);
const id = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
function numero(v: string | undefined, campo: string, e: Errores, o: { entero?: boolean; min?: number; max?: number; req?: string } = {}): number | null {
  const p = parsearNumero(v ?? "");
  if (p === null) { if (o.req) e[campo] = o.req; return null; }
  if (p === "NaN" || (o.entero && !/^-?\d+(\.0+)?$/.test(p))) { e[campo] = o.entero ? "Número entero (sin decimales)" : "Número inválido"; return null; }
  const n = Number(p);
  if (o.min !== undefined && n < o.min) { e[campo] = `Mínimo ${o.min}`; return null; }
  if (o.max !== undefined && n > o.max) { e[campo] = `Máximo ${o.max.toLocaleString("es-AR")}`; return null; }
  return n;
}

/** Flete: neto = tarifa por tonelada × toneladas; IVA según el parámetro (21 % si no está). */
export function calcularFlete(tarifa: number | null, kg: number | null, alicuotaIva: number) {
  if (tarifa === null || kg === null) return { neto: null, iva: null, total: null };
  const neto = new Decimal(tarifa).mul(kg).div(1000).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const iva = neto.mul(alicuotaIva).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { neto, iva, total: neto.add(iva) };
}

export async function guardarEgreso(x: EntradaEgreso, egresoId: number | null, usuarioId: number): Promise<{ ok: true; id: number; aviso?: string | null } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  const fecha = fechaDe(x.fecha);
  if (!fecha) e.fecha = "Fecha obligatoria";
  const productoId = id(x.productoId), titularId = id(x.titularId);
  if (!productoId) e.productoId = "Elegí el cereal";
  if (!titularId) e.titularId = "Elegí de quién es el cereal";
  const directo = x.directo === "1" || x.directo === "on";
  const kgNetos = numero(x.kgNetos, "kgNetos", e, { entero: true, min: 1, max: 100000, req: "Cargá los kg netos" });
  const kgDeclarados = numero(x.kgDeclarados, "kgDeclarados", e, { entero: true, min: 0, max: 100000 });
  const humedad = numero(x.humedad, "humedad", e, { min: 0, max: 60 });
  const ph = numero(x.ph, "ph", e, { min: 0, max: 200 });
  const kgDescargados = numero(x.kgDescargados, "kgDescargados", e, { entero: true, min: 0, max: 100000 });
  let kgAplicados = numero(x.kgAplicados, "kgAplicados", e, { entero: true, min: 0, max: 100000 });
  const humedadDescarga = numero(x.humedadDescarga, "humedadDescarga", e, { min: 0, max: 60 });
  const phDescarga = numero(x.phDescarga, "phDescarga", e, { min: 0, max: 200 });
  const proteina = numero(x.proteina, "proteina", e, { min: 0, max: 100 });
  const factor = numero(x.factor, "factor", e, { min: 0, max: 200 });
  const km = numero(x.km, "km", e, { entero: true, min: 0, max: 10000 });
  const tarifa = numero(x.tarifaFlete, "tarifaFlete", e, { min: 0, max: 1e8 });
  const otros = numero(x.otrosFlete, "otrosFlete", e, { min: 0, max: 1e10 });
  const vto = x.vtoFacturaFlete ? fechaDe(x.vtoFacturaFlete) : null;
  if (x.vtoFacturaFlete && !vto) e.vtoFacturaFlete = "Fecha inválida";
  // Silos: los kg de cada silo suman los netos (salvo directo, que no sale de un silo)
  const silos: { siloId: number; kg: number }[] = [];
  if (!directo) {
    for (const [k, v] of Object.entries(x.silos ?? {})) {
      const sid = id(k);
      const kg = numero(v, `silo_${k}`, e, { entero: true, min: 0, max: 100000 });
      if (sid && kg) silos.push({ siloId: sid, kg });
    }
    const suma = silos.reduce((a, s) => a + s.kg, 0);
    if (!silos.length) e.silos = "Indicá de qué silo sale (y cuántos kg)";
    else if (kgNetos !== null && suma !== kgNetos) e.silos = `Los kg de los silos suman ${suma.toLocaleString("es-AR")} y los netos son ${kgNetos.toLocaleString("es-AR")}`;
  }
  // FB-428: sin kg aplicados escritos, con los descargados y la humedad de descarga se calculan con la tabla de merma del
  // cereal (humedad → merma %, más volátil, manipuleo y zaranda), como en los ingresos
  if (kgAplicados === null && kgDescargados !== null && humedadDescarga !== null && productoId && !e.kgAplicados) {
    const r = await reglasMermaCereal(productoId);
    if (r?.tabla.length) kgAplicados = kgDescargados - mermaPropuesta(kgDescargados, humedadDescarga, null, null, r).kg;
  }
  const srv = x.serviciosEnviados ? leerServicios(x.servicios ?? []) : null;
  if (srv && !srv.ok) e.servicios = srv.error;
  if (Object.keys(e).length) return { ok: false, errores: e };
  const alicuota = await parametroNumero("IVA_FLETES", 21);
  const flete = calcularFlete(tarifa, kgDescargados ?? kgNetos, alicuota);

  let antesContratos: { contrato: string | null; contratoExcedente: string | null } | null = null;
  const r = await prisma.$transaction(async (tx) => {
    const actual = egresoId ? await tx.egresoPlanta.findUnique({ where: { id: egresoId }, include: { silos: true } }) : null;
    if (actual) antesContratos = { contrato: actual.contrato, contratoExcedente: actual.contratoExcedente };
    if (egresoId && !actual) return { ok: false as const, errores: { _: "Egreso inexistente" } };
    if (actual?.anulado) return { ok: false as const, errores: { _: "El egreso está anulado" } };
    const ref: Errores = {};
    if (!(await tx.productoCarga.findFirst({ where: { id: productoId!, activo: true } }))) ref.productoId = "Cereal inválido";
    if (!(await tx.cliente.findFirst({ where: { id: titularId!, OR: [{ activo: true }, { id: actual?.titularId ?? 0 }] } }))) ref.titularId = "Titular inválido";
    const validos = await tx.siloPlanta.findMany({ where: { id: { in: silos.map((s) => s.siloId) } } });
    if (validos.length !== silos.length) ref.silos = "Silo inválido";
    const compradorId = x.compradorId && /^\d+$/.test(x.compradorId) ? Number(x.compradorId) : null;
    if (compradorId && !(await tx.cliente.findUnique({ where: { id: compradorId } }))) ref.compradorId = "Comprador inválido";
    // FB-355: campo / lote / campaña (solo para los directos)
    let campoId = directo ? id(x.campoId) : null;
    const loteId = directo ? id(x.loteId) : null, campaniaId = directo ? id(x.campaniaId) : null;
    if (loteId) {
      const lote = await tx.lote.findUnique({ where: { id: loteId } });
      if (!lote) ref.loteId = "Lote inválido";
      else if (campoId && lote.campoId !== campoId) ref.loteId = "El lote no es de ese campo";
      else campoId = lote.campoId;
    }
    if (campoId && !(await tx.campo.findUnique({ where: { id: campoId } }))) ref.campoId = "Campo inválido";
    if (campaniaId && !(await tx.campania.findUnique({ where: { id: campaniaId } }))) ref.campaniaId = "Campaña inválida";
    if (Object.keys(ref).length) return { ok: false as const, errores: ref };
    const data = {
      fecha: fecha!, romaneo: txt(x.romaneo, 40), ctg: txt(x.ctg, 40), cartaPorte: txt(x.cartaPorte, 40), contrato: txt(x.contrato, 80), compradorId, contratoExcedente: x.contrato?.trim() ? txt(x.contratoExcedente, 80) : null,
      productoId: productoId!, titularId: titularId!, directo, campoId, loteId, campaniaId,
      chofer: txt(x.chofer), transporte: txt(x.transporte), patente: txt(x.patente, 40), destino: txt(x.destino), localidad: txt(x.localidad),
      remitenteComercial: txt(x.remitenteComercial), cupo: txt(x.cupo, 60), entregador: txt(x.entregador),
      kgNetos: kgNetos!, kgDeclarados, humedad: humedad?.toString() ?? null, ph: ph?.toString() ?? null, observaciones: txt(x.observaciones, 2000),
      kgDescargados, kgAplicados, humedadDescarga: humedadDescarga?.toString() ?? null, phDescarga: phDescarga?.toString() ?? null,
      proteina: proteina?.toString() ?? null, factor: factor?.toString() ?? null, obsDescarga: txt(x.obsDescarga, 1000),
      km, tarifaFlete: tarifa?.toString() ?? null, netoFlete: flete.neto?.toString() ?? null, ivaFlete: flete.iva?.toString() ?? null, totalFlete: flete.total?.toString() ?? null,
      otrosFlete: otros?.toString() ?? null, facturaFlete: txt(x.facturaFlete, 40), vtoFacturaFlete: vto, usuarioId,
    };
    const g = actual ? await tx.egresoPlanta.update({ where: { id: actual.id }, data }) : await tx.egresoPlanta.create({ data });
    await tx.egresoPlantaSilo.deleteMany({ where: { egresoId: g.id } });
    if (silos.length) await tx.egresoPlantaSilo.createMany({ data: silos.map((s) => ({ egresoId: g.id, siloId: s.siloId, kg: s.kg })) });
    // FB-424: servicios del comprador: los del formulario o, si no vinieron y la CTG no tiene, los de su lista de precios
    if (srv?.ok) await guardarServiciosEgreso(tx, g.id, srv.servicios);
    else if (compradorId && !(await tx.servicioEgreso.count({ where: { egresoId: g.id } }))) {
      const cereal = await tx.productoCarga.findUnique({ where: { id: productoId! }, select: { humedadBase: true } });
      await guardarServiciosEgreso(tx, g.id, calcularServicios(await preciosComprador(compradorId, tx), { productoId, kgNetos, kgDescargados, kgAplicados, humedadDescarga }, cereal?.humedadBase == null ? null : Number(cereal.humedadBase)));
    }
    await auditar({ usuarioId, operacion: actual ? "EDITAR" : "CREAR", modulo: "planta", registroId: g.id, antes: actual ? { egreso: actual } : undefined, despues: { egreso: g, silos } }, tx);
    // FB-355: la cosecha del egreso directo (y la del ingreso directo con el mismo CTG, que toma el comprador)
    const aviso = await sincronizarCosechaEgreso(tx, g.id);
    if (g.ctg && directo) for (const i of await tx.ingresoPlanta.findMany({ where: { ctg: g.ctg, directo: true, anulado: false }, select: { id: true } })) await sincronizarCosecha(tx, i.id);
    return { ok: true as const, id: g.id, aviso };
  });
  // FB-289: si se cargó (o cambió) el N° de contrato, el egreso se aplica a ese contrato (y lo que pasa, al del excedente)
  if (r.ok) await aplicarSegunCampos(r.id, usuarioId, antesContratos);
  return r;
}

export async function anularEgreso(egresoId: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo" };
  const x = await prisma.egresoPlanta.findUnique({ where: { id: egresoId } });
  if (!x || x.anulado) return { ok: false as const, error: "Egreso inexistente o ya anulado" };
  const g = await prisma.$transaction(async (tx) => {
    const g = await tx.egresoPlanta.update({ where: { id: egresoId }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 500) } });
    await sincronizarCosechaEgreso(tx, egresoId); // FB-355: su cosecha se da de baja
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: egresoId, antes: { egreso: x }, despues: { egreso: g } }, tx);
    return g;
  });
  void g;
  return { ok: true as const };
}

/** Clave del dueño del stock: «P» propio (Campo Fértil, compras y canjes) o el id del tercero en acopio. */
export const claveDuenio = (o: { acopioDe: number | null }) => (o.acopioDe === null ? "P" : String(o.acopioDe));

/**
 * Stock de la planta (FB-160, FB-184): kilos con merma de los ingresos a planta (sin directos ni anulados) menos los
 * kg de los egresos (por silo), por cereal, silo y dueño.
 */
export async function stockConEgresos() {
  const [ingresos, egresos, productos, silos, internos] = await Promise.all([
    prisma.ingresoPlanta.groupBy({ by: ["productoId", "siloId", "operacion", "productorId"], where: { anulado: false, directo: false }, _sum: { kgConMerma: true } }),
    prisma.egresoPlantaSilo.findMany({ where: { egreso: { anulado: false, directo: false } }, include: { egreso: { select: { productoId: true, titularId: true } } } }),
    prisma.productoCarga.findMany({ select: { id: true, nombre: true } }),
    prisma.siloPlanta.findMany({ select: { id: true, nombre: true } }),
    prisma.cliente.findMany({ where: { interno: true }, select: { id: true } }),
  ]);
  const esInterno = new Set(internos.map((c) => c.id));
  const filas = new Map<string, { productoId: number; siloId: number | null; acopioDe: number | null; ingresado: number; egresado: number }>();
  const fila = (productoId: number, siloId: number | null, acopioDe: number | null) => {
    const k = `${productoId}|${siloId ?? ""}|${acopioDe ?? "P"}`;
    let f = filas.get(k);
    if (!f) filas.set(k, (f = { productoId, siloId, acopioDe, ingresado: 0, egresado: 0 }));
    return f;
  };
  for (const i of ingresos) fila(i.productoId, i.siloId, i.operacion === "ACOPIO" ? i.productorId : null).ingresado += i._sum.kgConMerma ?? 0;
  for (const s of egresos) fila(s.egreso.productoId, s.siloId, esInterno.has(s.egreso.titularId) ? null : s.egreso.titularId).egresado += s.kg;
  const terceros = await prisma.cliente.findMany({ where: { id: { in: [...filas.values()].map((f) => f.acopioDe).filter((v): v is number => v !== null) } }, select: { id: true, razonSocial: true } });
  return [...filas.values()].map((f) => ({
    ...f,
    cereal: productos.find((p) => p.id === f.productoId)?.nombre ?? "—",
    silo: f.siloId ? silos.find((s) => s.id === f.siloId)?.nombre ?? "—" : "Sin silo",
    duenio: f.acopioDe === null ? "Propio" : terceros.find((c) => c.id === f.acopioDe)?.razonSocial ?? "—",
    kg: f.ingresado - f.egresado,
  }));
}

/** Opciones del formulario de egreso: cereales, titulares, silos y el stock disponible (para orientar). */
export async function opcionesEgreso() {
  const [cereales, clientes, silos, stock, campos, lotes, campanias] = await Promise.all([
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, humedadBase: true, mermaVolatil: true, mermaManipuleo: true, mermaZaranda: true, tablaMermaHumedad: { select: { humedad: true, porcentaje: true } } } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: [{ interno: "desc" }, { razonSocial: "asc" }], select: { id: true, razonSocial: true, interno: true } }),
    prisma.siloPlanta.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    stockConEgresos(),
    // FB-355: para los directos de cereal propio (campo, lote y campaña de donde sale: genera la cosecha)
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.lote.findMany({ where: { activo: true }, orderBy: [{ campoId: "asc" }, { nombre: "asc" }], select: { id: true, nombre: true, campoId: true } }),
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" }, select: { id: true, nombre: true } }),
  ]);
  return {
    cereales: cereales.map((c) => ({ valor: String(c.id), etiqueta: c.nombre, reglas: reglasDe(c) })), // FB-428: tabla de merma
    titulares: clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial, interno: c.interno })),
    silos: silos.map((s) => ({ valor: String(s.id), etiqueta: s.nombre })),
    stock: stock.map((s) => ({ productoId: String(s.productoId), siloId: s.siloId ? String(s.siloId) : "", acopioDe: s.acopioDe ? String(s.acopioDe) : "", kg: s.kg })),
    campos: campos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
    lotes: lotes.map((l) => ({ valor: String(l.id), etiqueta: l.nombre, campoId: String(l.campoId) })),
    campanias: campanias.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
    // FB-424: para calcular los servicios del comprador en el formulario
    humedadBase: Object.fromEntries(cereales.map((c) => [String(c.id), c.humedadBase === null ? null : Number(c.humedadBase)])) as Record<string, number | null>,
    preciosComprador: await preciosComprador(),
  };
}
export type OpcionesEgreso = Awaited<ReturnType<typeof opcionesEgreso>>;

const normCtg = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");
/**
 * FB-236: datos del viaje con ese CTG / remito (carta de porte del viaje), para completar el egreso: fecha, cereal, de
 * quién es, kilos de salida y de llegada, transporte, chofer, patente, destino y km. Null si no hay ninguno.
 */
export async function datosViajePorCtg(texto: string): Promise<{ viaje: string; valores: Record<string, string> } | null> {
  const t = normCtg(texto ?? "");
  if (t.length < 3) return null;
  const cand = await prisma.viaje.findMany({
    where: { estado: { not: "CANCELADO" }, cartaPorte: { contains: t.replace(/\D/g, "").slice(-3) || t, mode: "insensitive" } },
    include: { destino: true, chofer: true, camion: true, acoplado: true, transportista: true, producto: true },
    orderBy: { fecha: "desc" }, take: 500,
  });
  const v = cand.find((x) => normCtg(x.cartaPorte ?? "") === t);
  if (!v) return null;
  const interno = v.mercaderiaPropia ? await prisma.cliente.findFirst({ where: { interno: true, activo: true }, orderBy: { id: "asc" } }) : null;
  const kg = (x: { toString(): string } | null) => (x == null ? "" : String(Math.round(Number(x.toString()) * 1000)));
  const valores: Record<string, string> = {
    fecha: v.fecha.toISOString().slice(0, 10),
    productoId: v.producto?.esCereal ? String(v.productoId) : "",
    titularId: interno ? String(interno.id) : "", // solo si es mercadería propia: el cliente del flete no siempre es el dueño del cereal
    kgNetos: kg(v.toneladas), kgDescargados: kg(v.toneladasDestino),
    transporte: v.tipoTransporte === "CONTRATADO" ? (v.transportista?.razonSocial ?? "") : "Propio",
    chofer: v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "",
    patente: [v.camion?.patente, v.acoplado?.patente].filter(Boolean).join(" / "),
    destino: v.destino.nombre, localidad: v.destino.localidad ?? "",
    km: v.kmReales != null ? String(v.kmReales) : v.kmEstimados != null ? String(v.kmEstimados) : "",
  };
  return { viaje: `V-${String(v.numero).padStart(5, "0")}`, valores: Object.fromEntries(Object.entries(valores).filter(([, x]) => x !== "")) };
}
