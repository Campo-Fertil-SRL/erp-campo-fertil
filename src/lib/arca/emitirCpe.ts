// FB-465: emitir la carta de porte automotor desde el ERP (de un egreso de planta o de un ingreso que sale del campo),
// anularla, y confirmar el arribo y la confirmación definitiva de lo que recibe la planta. Cada emisión se guarda antes
// de mandarla: si se corta la comunicación, la próxima vez se pregunta a ARCA por ese número de orden (manual 1.3) y
// nunca se emite otra carta de porte por la misma carga sin saberlo.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { ambienteArca, cuitValido, estadoCertificado, soloDigitos, type Ambiente } from "./config";
import { consultarCtg, ErrorArca, tiposGrano, type CartaPorteArca } from "./wscpe";
import { reglasMermaCereal } from "../planta/consultas";
import { calcularArribo } from "../planta/mermaArribo";
import { anularCpe, autorizarCpeAutomotor, confirmacionDefinitiva, confirmarArribo, consultarPorOrden, cpePorDestino, INTERVINIENTES, MOTIVOS_ANULACION, plantas, ultimoNroOrden, type SolicitudCpe } from "./wscpeEmision";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const ent = (t: string | undefined) => { const v = (t ?? "").trim().replace(/\./g, ""); return /^\d+$/.test(v) ? Number(v) : null; };
const dec = (t: string | undefined) => { const v = (t ?? "").trim().replace(/\./g, "").replace(",", "."); return v && Number.isFinite(Number(v)) ? Number(v) : null; };
const DOMINIO = /^([A-Z]{3}\d{3}|[A-Z]{2}\d{3}[A-Z]{2})$/;

/** La razón social que emite, con el certificado de ARCA cargado y su sucursal (vacía = 1). */
async function solicitante(razonSocialId: number, amb: Ambiente, origen?: string) {
  const rs = await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } });
  if (!rs || !cuitValido(rs.cuit ?? "")) return null;
  const e = await estadoCertificado(rs.cuit!, amb).catch(() => null);
    // FB-472: la que sale del campo (como productor) va con su propia sucursal (ej. la 0); la de la planta, con la otra
  const sucursal = origen === "CAMPO" ? rs.sucursalCpeCampo ?? rs.sucursalCpe ?? 1 : rs.sucursalCpe ?? 1;
  return e?.certificado?.coincide ? { rs, cuit: soloDigitos(rs.cuit), sucursal } : null;
}

/** Lee y revisa lo cargado en el formulario de emisión. */
export function leerSolicitud(x: Record<string, string | undefined>, cuitSolicitante: string): { ok: true; s: SolicitudCpe } | { ok: false; error: string } {
  const cuitDe = (k: string, nombre: string, obligatorio: boolean): string | null | false => {
    const c = soloDigitos(x[k]);
    if (!c) return obligatorio ? (fallo = `Falta el CUIT de ${nombre}`, false) : null;
    return cuitValido(c) ? c : (fallo = `El CUIT de ${nombre} no es válido`, false);
  };
  let fallo = "";
  const tipo = x.origenTipo === "CAMPO" ? "CAMPO" : "PLANTA";
  const oProv = ent(x.origenProvincia), oLoc = ent(x.origenLocalidad), oPlanta = ent(x.origenPlanta);
  if (!oProv || !oLoc) return { ok: false, error: "Elegí la provincia y la localidad de origen" };
  if (tipo === "PLANTA" && !oPlanta) return { ok: false, error: "Elegí la planta de origen" };
  const retiro = x.retiroProductor === "1";
  const remitenteProductor = retiro ? cuitDe("cuitRemitenteComercialProductor", "el remitente comercial productor", true) : null;
  const intervinientes: SolicitudCpe["intervinientes"] = {};
  for (const [k, n] of INTERVINIENTES) { const c = cuitDe(`itv__${k}`, n.toLowerCase(), false); if (c) intervinientes[k] = c; }
  const codGrano = ent(x.codGrano), cosecha = ent(x.cosecha), bruto = ent(x.pesoBruto), tara = ent(x.pesoTara);
  if (!codGrano) return { ok: false, error: "Elegí el grano" };
  if (!cosecha || String(cosecha).length !== 4) return { ok: false, error: "La cosecha va con 4 números (ej. 2526 para la 2025/26)" };
  if (!bruto || !tara || tara <= 0 || bruto <= tara) return { ok: false, error: "Revisá el peso bruto y la tara (en kg; el bruto tiene que ser mayor que la tara)" };
  const destinoCuit = cuitDe("destinoCuit", "el destino", true), destinatario = cuitDe("destinatarioCuit", "el destinatario", true);
  const dProv = ent(x.destinoProvincia), dLoc = ent(x.destinoLocalidad), dPlanta = ent(x.destinoPlanta), destinoCampo = x.destinoCampo === "1";
  if (!dProv || !dLoc) return { ok: false, error: "Elegí la provincia y la localidad de destino" };
  if (!destinoCampo && !dPlanta) return { ok: false, error: "Elegí la planta de destino" };
  const transportista = cuitDe("cuitTransportista", "el transportista", true), chofer = cuitDe("cuitChofer", "el chofer", true), pagador = cuitDe("cuitPagadorFlete", "quien paga el flete", true);
  const intermediario = cuitDe("cuitIntermediarioFlete", "el intermediario del flete", false);
  const dominios = [x.dominio1, x.dominio2, x.dominio3].map((d) => (d ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")).filter(Boolean);
  if (!dominios.length) return { ok: false, error: "Falta la patente del camión" };
  const malDom = dominios.find((d) => !DOMINIO.test(d));
  if (malDom) return { ok: false, error: `La patente ${malDom} no es válida (ej. AB123CD o ABC123)` };
  const partida = (x.fechaPartida ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(partida)) return { ok: false, error: "Falta la fecha y hora de partida" };
  const km = ent(x.km);
  if (!km) return { ok: false, error: "Faltan los km a recorrer" };
  const tarifa = (x.tarifa ?? "").trim() ? dec(x.tarifa) : null;
  if ((x.tarifa ?? "").trim() && (tarifa === null || tarifa <= 0)) return { ok: false, error: "Revisá la tarifa" };
  if (fallo || [remitenteProductor, destinoCuit, destinatario, transportista, chofer, pagador, intermediario].includes(false)) return { ok: false, error: fallo || "Revisá los CUIT" };
  return {
    ok: true,
    s: {
      cuitSolicitante,
      origen: tipo === "PLANTA" ? { tipo, codProvincia: oProv, codLocalidad: oLoc, planta: oPlanta! } : { tipo, codProvincia: oProv, codLocalidad: oLoc },
      correspondeRetiroProductor: retiro, cuitRemitenteComercialProductor: remitenteProductor || null, intervinientes,
      carga: { codGrano, cosecha, pesoBruto: bruto, pesoTara: tara },
      destino: { cuit: destinoCuit as string, esDestinoCampo: destinoCampo, codProvincia: dProv, codLocalidad: dLoc, planta: destinoCampo ? null : dPlanta },
      cuitDestinatario: destinatario as string,
      transporte: { cuitTransportista: transportista as string, dominios, fechaHoraPartida: partida.length === 16 ? `${partida}:00` : partida, km, codigoTurno: x.turno?.trim() || null, cuitChofer: chofer as string, tarifa, cuitPagadorFlete: pagador as string, cuitIntermediarioFlete: intermediario || null, noFumigada: x.noFumigada === "1" },
      observaciones: x.observaciones?.trim() || null,
    },
  };
}

/** Si quedó alguna emisión a medias (se cortó la comunicación), se averigua en ARCA si salió. */
async function resolverPendientes(cuitRep: string, sucursal: number, amb: Ambiente) {
  for (const p of await prisma.cartaPorteEmitida.findMany({ where: { cuitSolicitante: cuitRep, ambiente: amb, sucursal, estado: "ENVIANDO" } })) {
    const c = await consultarPorOrden(cuitRep, cuitRep, p.sucursal, p.nroOrden, amb);
    if (c) await registrarEmitida(p.id, c);
    else await prisma.cartaPorteEmitida.update({ where: { id: p.id }, data: { estado: "ERROR", error: "ARCA no la tiene: no se emitió" } });
  }
}

async function registrarEmitida(id: number, c: CartaPorteArca) {
  const p = await prisma.cartaPorteEmitida.update({ where: { id }, data: { ctg: c.ctg || null, estado: c.estado ?? "AC", error: null } });
  // FB-466: la de prueba (homologación) no tiene validez: no se carga como CTG del egreso o del ingreso
  if (p.ambiente !== ambienteArca()) return p;
  const cp = `${p.sucursal}-${p.nroOrden}`;
  if (p.egresoId) await prisma.egresoPlanta.update({ where: { id: p.egresoId }, data: { ctg: c.ctg || undefined, cartaPorte: cp } });
  if (p.ingresoId) await prisma.ingresoPlanta.update({ where: { id: p.ingresoId }, data: { ctg: c.ctg || undefined, cartaPorte: cp } });
  return p;
}

/** Emite la carta de porte en ARCA y la deja en el egreso o el ingreso del que sale. */
export async function emitirCartaPorte(x: Record<string, string | undefined>, usuarioId: number): Promise<R<{ id: number; ctg: string; prueba: boolean }>> {
  // FB-466: «homologacion» = de prueba, en el ambiente de pruebas de ARCA (sin validez), con su propio certificado
  const amb: Ambiente = x.ambiente === "homologacion" ? "homologacion" : ambienteArca();
  const prueba = amb !== ambienteArca();
  const sol = await solicitante(Number(x.razonSocialId), amb, x.origenTipo);
  if (!sol) return { ok: false, error: prueba ? "Elegí una razón social con el certificado de pruebas cargado (Configuración → ARCA)" : "Elegí una razón social conectada con ARCA (Configuración → ARCA)" };
  const egresoId = Number(x.egresoId) || null, ingresoId = Number(x.ingresoId) || null;
  if (egresoId && !(await prisma.egresoPlanta.findFirst({ where: { id: egresoId, anulado: false } }))) return { ok: false, error: "El egreso no existe o está anulado" };
  if (ingresoId && !(await prisma.ingresoPlanta.findFirst({ where: { id: ingresoId, anulado: false } }))) return { ok: false, error: "El ingreso no existe o está anulado" };
  const leido = leerSolicitud(x, sol.cuit);
  if (!leido.ok) return leido;
  try {
    await resolverPendientes(sol.cuit, sol.sucursal, amb);
    // Ya tiene una carta de porte vigente emitida desde el ERP: no se emite otra
    const ya = await prisma.cartaPorteEmitida.findFirst({ where: { OR: [egresoId ? { egresoId } : { id: -1 }, ingresoId ? { ingresoId } : { id: -1 }], ambiente: amb, estado: { notIn: ["ERROR", "AN", "ENVIANDO"] } } });
    if (ya && !prueba) return { ok: false, error: `Ya tiene la carta de porte ${ya.sucursal}-${ya.nroOrden} (CTG ${ya.ctg ?? "—"}): anulala primero si hay que hacer otra` };
    const nro = (await ultimoNroOrden(sol.cuit, sol.sucursal, amb)) + 1;
    const data = { razonSocialId: sol.rs.id, cuitSolicitante: sol.cuit, ambiente: amb, sucursal: sol.sucursal, nroOrden: nro, origen: leido.s.origen.tipo, egresoId, ingresoId, datos: JSON.parse(JSON.stringify(leido.s)), usuarioId };
    // FB-469: un intento que ARCA rechazó no usó el número: se reusa esa fila
    const previo = await prisma.cartaPorteEmitida.findUnique({ where: { cuitSolicitante_ambiente_tipoCpe_sucursal_nroOrden: { cuitSolicitante: sol.cuit, ambiente: amb, tipoCpe: 74, sucursal: sol.sucursal, nroOrden: nro } } });
    if (previo && previo.estado !== "ERROR") return { ok: false, error: `El número ${sol.sucursal}-${nro} ya está usado en el sistema (CTG ${previo.ctg ?? "—"}) y ARCA todavía no lo informa: probá de nuevo en unos minutos` };
    const p = previo
      ? await prisma.cartaPorteEmitida.update({ where: { id: previo.id }, data: { ...data, estado: "ENVIANDO", ctg: null, error: null, motivoAnulacion: null } })
      : await prisma.cartaPorteEmitida.create({ data });
    try {
      const c = await autorizarCpeAutomotor(sol.cuit, leido.s, sol.sucursal, nro, amb);
      const g = await registrarEmitida(p.id, c);
      await auditar({ usuarioId, operacion: "CREAR", modulo: "planta", registroId: egresoId ?? ingresoId ?? p.id, despues: { cartaPorte: `${g.sucursal}-${g.nroOrden}`, ctg: g.ctg, estado: g.estado, egresoId, ingresoId, prueba } });
      return { ok: true, id: p.id, ctg: g.ctg ?? "", prueba };
    } catch (e) {
      if (e instanceof ErrorArca) {
        // ARCA la rechazó: ese número de orden no se usó
        await prisma.cartaPorteEmitida.update({ where: { id: p.id }, data: { estado: "ERROR", error: e.message.slice(0, 1000) } });
        return { ok: false, error: `ARCA no la emitió: ${e.message}` };
      }
      // Se cortó: puede que ARCA la haya emitido igual
      const c = await consultarPorOrden(sol.cuit, sol.cuit, sol.sucursal, nro, amb).catch(() => null);
      if (c) { const g = await registrarEmitida(p.id, c); return { ok: true, id: p.id, ctg: g.ctg ?? "", prueba }; }
      await prisma.cartaPorteEmitida.update({ where: { id: p.id }, data: { error: (e as Error).message.slice(0, 1000) } });
      return { ok: false, error: `No hubo respuesta de ARCA (${(e as Error).message}). No se sabe si se emitió: la próxima vez que emitas se revisa sola, o volvé a abrir esta pantalla en unos minutos.` };
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function anularCartaPorte(id: number, motivo: string, observaciones: string, usuarioId: number): Promise<R> {
  const p = await prisma.cartaPorteEmitida.findUnique({ where: { id } });
  if (!p || !["AC", "CO"].includes(p.estado)) return { ok: false, error: "Solo se puede anular una carta de porte activa (todavía sin arribo)" };
  if (!MOTIVOS_ANULACION[motivo]) return { ok: false, error: "Elegí el motivo" };
  if (motivo === "3" && !observaciones.trim()) return { ok: false, error: "Con el motivo «Otro», escribí por qué" };
  try {
    const estado = await anularCpe(p.cuitSolicitante, p.sucursal, p.nroOrden, motivo, observaciones, p.ambiente === "homologacion" ? "homologacion" : "produccion");
    await prisma.cartaPorteEmitida.update({ where: { id }, data: { estado, motivoAnulacion: `${MOTIVOS_ANULACION[motivo]}${observaciones.trim() ? `: ${observaciones.trim()}` : ""}`.slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: p.egresoId ?? p.ingresoId ?? id, antes: { cartaPorte: `${p.sucursal}-${p.nroOrden}`, ctg: p.ctg }, despues: { estado, motivo: MOTIVOS_ANULACION[motivo] } });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Las razones sociales con el certificado de ARCA cargado (CUIT, solo dígitos). */
async function cuitsConCertificado() {
  const rs = await prisma.razonSocial.findMany({ where: { activo: true, cuit: { not: null } }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }] });
  const conCert: { cuit: string; nombre: string }[] = [];
  for (const r of rs) if (cuitValido(r.cuit ?? "") && (await estadoCertificado(r.cuit!).catch(() => null))?.certificado?.coincide) conCert.push({ cuit: soloDigitos(r.cuit), nombre: r.nombre });
  return conCert;
}

/** Para confirmar una carta de porte recibida: la razón social que es destinataria (con certificado) y sus números. */
async function cartaRecibida(ctg: string) {
  const nro = soloDigitos(ctg);
  if (!nro) throw new Error("Falta el CTG");
  const conCert = (await cuitsConCertificado()).map((x) => x.cuit);
  if (!conCert.length) throw new Error("Ninguna razón social está conectada con ARCA (Configuración → ARCA)");
  let c: CartaPorteArca | null = null, rep = conCert[0];
  for (const cu of conCert) { try { c = await consultarCtg(cu, nro); rep = cu; break; } catch (e) { if (!(e instanceof ErrorArca)) throw e; } }
  if (!c || c.sucursal === null || c.nroOrden === null) throw new Error(`ARCA no encontró la carta de porte con CTG ${nro}`);
  const dest = c.cuitDestinatario ?? c.destino.cuit;
  const solicitanteCuit = conCert.find((x) => x === dest) ?? rep;
  if (dest && !conCert.includes(dest)) throw new Error(`El destinatario de esa carta de porte (CUIT ${dest}) no es una razón social conectada con ARCA: la confirma el destinatario`);
  return { c, rep: solicitanteCuit, nro };
}

export interface PesadaArribo { pesoBruto?: string; pesoTara?: string; humedad?: string; volatil?: string; manipuleo?: string; mermaHumedad?: string; zaranda?: string }

/** FB-474: el bruto, la tara y la humedad que midió la planta (obligatorios para confirmar el arribo). */
export function leerPesadaArribo(x: PesadaArribo): { ok: true; bruto: number; tara: number; humedad: number; volatil: number; manipuleo: number; mermaHumedad: number | null; zaranda: number | null } | { ok: false; error: string } {
  const bruto = ent(x.pesoBruto), tara = ent(x.pesoTara);
  // la humedad se escribe con coma o con punto decimal (14,5 o 14.5)
  const h = (x.humedad ?? "").trim().replace(",", "."), humedad = /^\d+(\.\d+)?$/.test(h) ? Number(h) : null;
  if (!bruto || !tara) return { ok: false, error: "Para confirmar el arribo, cargá el peso bruto y la tara (en kg)" };
  if (bruto <= tara) return { ok: false, error: "El peso bruto tiene que ser mayor que la tara" };
  if (humedad === null) return { ok: false, error: "Para confirmar el arribo, cargá la humedad (%)" };
  if (humedad < 0 || humedad > 50) return { ok: false, error: "Revisá la humedad: es un porcentaje entre 0 y 50" };
  // volátil y manipuleo: % (vacío = 0; el formulario propone los del cereal)
  const pct = (t: string | undefined) => { const v = (t ?? "").trim().replace(",", "."); return v === "" ? 0 : /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; };
  const volatil = pct(x.volatil), manipuleo = pct(x.manipuleo);
  if (volatil === null || volatil > 20) return { ok: false, error: "Revisá el % de volátil" };
  if (manipuleo === null || manipuleo > 20) return { ok: false, error: "Revisá el % de manipuleo" };
  // FB-474: la merma por humedad y la zaranda salen del cereal, pero se pueden cambiar (vacío = la del cereal)
  const opcional = (t: string | undefined) => ((t ?? "").trim() === "" ? undefined : pct(t));
  const mermaHumedad = opcional(x.mermaHumedad), zaranda = opcional(x.zaranda);
  if (mermaHumedad === null || (mermaHumedad ?? 0) > 50) return { ok: false, error: "Revisá el % de merma por humedad" };
  if (zaranda === null || (zaranda ?? 0) > 20) return { ok: false, error: "Revisá el % de zaranda" };
  return { ok: true, bruto, tara, humedad, volatil, manipuleo, mermaHumedad: mermaHumedad ?? null, zaranda: zaranda ?? null };
}

/**
 * FB-467: confirma el arribo de una carta de porte recibida, por su CTG (si hay un ingreso con ese CTG, queda anotado).
 * FB-474: solo con el bruto, la tara y la humedad de la planta; quedan guardados y el bruto y la tara se proponen en la
 * confirmación definitiva.
 */
/** FB-474: el cereal de la carta de porte: el del ingreso con ese CTG o, si no hay, el que se llama como el grano de ARCA. */
export async function cerealDeCarta(ctg: string, c: Pick<CartaPorteArca, "carga">, rep: string): Promise<number | null> {
  const i = await prisma.ingresoPlanta.findFirst({ where: { ctg, anulado: false }, select: { productoId: true } });
  if (i) return i.productoId;
  if (!c.carga.codGrano) return null;
  const nombre = (await tiposGrano(rep).catch(() => ({} as Record<string, string>)))[String(c.carga.codGrano)];
  const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z]/g, "");
  if (!nombre) return null;
  const ps = (await prisma.productoCarga.findMany({ where: { activo: true }, select: { id: true, nombre: true } })).filter((x) => n(nombre).startsWith(n(x.nombre)) || n(x.nombre) === n(nombre));
  return ps.length === 1 ? ps[0].id : null;
}

export async function confirmarArriboCtg(ctg: string, pesada: PesadaArribo, usuarioId: number): Promise<R<{ estado: string; neto?: number; mermaKg?: number }>> {
  const p = leerPesadaArribo(pesada);
  if (!p.ok) return p;
  try {
    const { c, rep, nro } = await cartaRecibida(ctg);
    if (c.estado !== "AC") return { ok: false, error: `La carta de porte está «${c.estadoNombre}»: el arribo se confirma cuando está activa` };
    // FB-474: el neto con las mermas del cereal (tabla de humedad, volátil, manipuleo y zaranda)
    const productoId = await cerealDeCarta(nro, c, rep);
    const calc = calcularArribo(p, productoId ? await reglasMermaCereal(productoId) : null);
    const estado = await confirmarArribo(rep, rep, c.sucursal!, c.nroOrden!);
    const datos = {
      bruto: p.bruto, tara: p.tara, humedad: p.humedad.toString(), productoId,
      pctHumedad: calc.pct.humedad.toString(), pctVolatil: calc.pct.volatil.toString(), pctManipuleo: calc.pct.manipuleo.toString(), pctZaranda: calc.pct.zaranda.toString(),
      kgHumedad: calc.kg.humedad, kgVolatil: calc.kg.volatil, kgManipuleo: calc.kg.manipuleo, kgZaranda: calc.kg.zaranda, neto: calc.neto, arriboEn: new Date(), usuarioId,
    };
    await prisma.recepcionCpe.upsert({ where: { ctg: nro }, create: { ctg: nro, ...datos }, update: datos });
    const ings = await prisma.ingresoPlanta.findMany({ where: { ctg: nro, anulado: false }, select: { id: true } });
    if (ings.length) await prisma.ingresoPlanta.updateMany({ where: { id: { in: ings.map((x) => x.id) } }, data: { cpeArriboEn: new Date(), cpeBrutoDescarga: p.bruto, cpeTaraDescarga: p.tara } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: ings[0]?.id ?? Number(nro.slice(-9)), despues: { ctg: nro, arcaArribo: estado, bruto: p.bruto, tara: p.tara, humedad: p.humedad, mermas: calc.kg, neto: calc.neto } });
    return { ok: true, estado, neto: calc.neto, mermaKg: calc.mermaKg };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** FB-467: confirmación definitiva de una carta de porte recibida, por su CTG, con el bruto y la tara de la descarga. */
export async function confirmarDefinitivaCtg(ctg: string, x: { pesoBruto?: string; pesoTara?: string; cuitRecibidor?: string }, usuarioId: number): Promise<R<{ estado: string }>> {
  const bruto = ent(x.pesoBruto), tara = ent(x.pesoTara);
  if (!bruto || !tara || bruto <= tara) return { ok: false, error: "Revisá el peso bruto y la tara de la descarga (en kg; el bruto tiene que ser mayor que la tara)" };
  const rec = soloDigitos(x.cuitRecibidor);
  if (rec && !cuitValido(rec)) return { ok: false, error: "El CUIT del representante recibidor no es válido" };
  try {
    const { c, rep, nro } = await cartaRecibida(ctg);
    if (c.estado !== "CF") return { ok: false, error: `La carta de porte está «${c.estadoNombre}»: primero hay que confirmar el arribo` };
    const estado = await confirmacionDefinitiva(rep, rep, c.sucursal!, c.nroOrden!, bruto, tara, rec || null);
    const ings = await prisma.ingresoPlanta.findMany({ where: { ctg: nro, anulado: false }, select: { id: true } });
    if (ings.length) await prisma.ingresoPlanta.updateMany({ where: { id: { in: ings.map((x) => x.id) } }, data: { cpeDefinitivaEn: new Date(), cpeBrutoDescarga: bruto, cpeTaraDescarga: tara } });
    await prisma.recepcionCpe.updateMany({ where: { ctg: nro }, data: { definitivaEn: new Date(), bruto, tara } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: ings[0]?.id ?? Number(nro.slice(-9)), despues: { ctg: nro, arcaConfirmacionDefinitiva: estado, bruto, tara } });
    return { ok: true, estado };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function ctgDelIngreso(ingresoId: number) {
  const i = await prisma.ingresoPlanta.findFirst({ where: { id: ingresoId, anulado: false } });
  return i?.ctg ?? null;
}

export async function confirmarArriboIngreso(ingresoId: number, pesada: PesadaArribo, usuarioId: number): Promise<R<{ estado: string; neto?: number; mermaKg?: number }>> {
  const ctg = await ctgDelIngreso(ingresoId);
  return ctg ? confirmarArriboCtg(ctg, pesada, usuarioId) : { ok: false, error: "El ingreso no tiene CTG cargado" };
}

export async function confirmarDefinitivaIngreso(ingresoId: number, x: { pesoBruto?: string; pesoTara?: string; cuitRecibidor?: string }, usuarioId: number): Promise<R<{ estado: string }>> {
  const ctg = await ctgDelIngreso(ingresoId);
  return ctg ? confirmarDefinitivaCtg(ctg, x, usuarioId) : { ok: false, error: "El ingreso no tiene CTG cargado" };
}

export interface Recibida { ctg: string; fechaPartida: string | null; estado: string; planta: number; razonSocial: string; cuitRep: string; ingreso: { id: number; numero: number; productor: string; kg: number } | null }

/**
 * FB-467: las cartas de porte que llegan a las plantas de las razones sociales conectadas con ARCA, por fecha de
 * partida (ARCA acepta hasta 3 días por consulta), con el ingreso del ERP que tenga ese CTG.
 */
export async function cartasRecibidas(desde: string, hasta: string): Promise<{ lista: Recibida[]; avisos: string[] }> {
  const avisos: string[] = [];
  const porCtg = new Map<string, Recibida>();
  const razones = await cuitsConCertificado();
  if (!razones.length) avisos.push("Ninguna razón social está conectada con ARCA: cargá el certificado en Configuración → ARCA.");
  for (const r of razones) {
    let pls: { nroPlanta: number }[] = [];
    try { pls = await plantas(r.cuit, r.cuit); } catch (e) { avisos.push(`${r.nombre}: no se pudieron traer sus plantas (${(e as Error).message})`); continue; }
    if (!pls.length) avisos.push(`${r.nombre}: ARCA no tiene plantas a su nombre`);
    for (const pl of pls) {
      try {
        for (const c of await cpePorDestino(r.cuit, pl.nroPlanta, desde, hasta)) porCtg.set(c.ctg, { ...c, planta: pl.nroPlanta, razonSocial: r.nombre, cuitRep: r.cuit, ingreso: null });
      } catch (e) {
        // sin cartas de porte en esas fechas ARCA contesta con un error: no es un problema
        if (!(e instanceof ErrorArca) || !(e.codigos.includes("800") || /no (se )?(encontr|exist)|sin (resultados|datos)/i.test(e.message))) avisos.push(`${r.nombre}, planta ${pl.nroPlanta}: ${(e as Error).message}`);
      }
    }
  }
  const ings = porCtg.size ? await prisma.ingresoPlanta.findMany({ where: { ctg: { in: [...porCtg.keys()] }, anulado: false }, include: { productor: { select: { razonSocial: true } } } }) : [];
  for (const i of ings) { const x = porCtg.get(i.ctg!); if (x) x.ingreso = { id: i.id, numero: i.numero, productor: i.productor.razonSocial, kg: i.kgSinMerma }; }
  return { lista: [...porCtg.values()].sort((a, b) => (b.fechaPartida ?? "").localeCompare(a.fechaPartida ?? "")), avisos };
}

/**
 * FB-468: las sucursales con las que esta razón social ya emitió cartas de porte automotor en ARCA. ARCA no da la
 * lista: se pregunta el último número de orden de las sucursales que aparecen en sus cartas de porte cargadas en el
 * sistema (egresos e ingresos donde es titular o productor, y las emitidas desde acá), además de la configurada y la 1.
 */
export async function sucursalesUsadas(razonSocialId: number): Promise<R<{ cuit: string; usadas: { sucursal: number; ultimo: number }[]; revisadas: number[] }>> {
  const rs = await prisma.razonSocial.findUnique({ where: { id: razonSocialId } });
  if (!rs || !cuitValido(rs.cuit ?? "")) return { ok: false, error: "La razón social no tiene un CUIT válido" };
  const cuit = soloDigitos(rs.cuit);
  const clientes = (await prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { id: true, cuit: true } })).filter((c) => soloDigitos(c.cuit) === cuit).map((c) => c.id);
  const [egr, ing, emi] = await Promise.all([
    prisma.egresoPlanta.findMany({ where: { titularId: { in: clientes }, cartaPorte: { not: null } }, select: { cartaPorte: true } }),
    prisma.ingresoPlanta.findMany({ where: { productorId: { in: clientes }, cartaPorte: { not: null } }, select: { cartaPorte: true } }),
    prisma.cartaPorteEmitida.findMany({ where: { cuitSolicitante: cuit, ambiente: ambienteArca() }, select: { sucursal: true } }),
  ]);
  const cuenta = new Map<number, number>();
  const sumar = (n: number) => { if (Number.isInteger(n) && n >= 0 && n <= 99999) cuenta.set(n, (cuenta.get(n) ?? 0) + 1); };
  for (const x of [...egr, ...ing]) { const m = /^\s*0*(\d{1,5})\s*-\s*\d+/.exec(x.cartaPorte ?? ""); if (m) sumar(Number(m[1])); }
  for (const x of emi) sumar(x.sucursal);
  // FB-472: también la 0 (la que usa ARCA para las que salen del campo como productor)
  const revisadas = [...new Set([0, 1, rs.sucursalCpe ?? 1, rs.sucursalCpeCampo ?? 0, ...[...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s)])].slice(0, 15).sort((a, b) => a - b);
  try {
    const usadas: { sucursal: number; ultimo: number }[] = [];
    for (const s of revisadas) {
      // una sucursal que ARCA no acepta (ej. la 0 por web service) no corta la consulta de las demás
      const u = await ultimoNroOrden(cuit, s).catch((e) => { if (s === 0 && e instanceof ErrorArca) return 0; throw e; });
      if (u > 0) usadas.push({ sucursal: s, ultimo: u });
    }
    return { ok: true, cuit, usadas, revisadas };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * FB-470: «Revisar sin emitir»: los mismos controles que la emisión y, en castellano, lo que se mandaría a ARCA.
 * No manda nada ni pide número de orden.
 */
export async function revisarCartaPorte(x: Record<string, string | undefined>): Promise<R<{ resumen: string[] }>> {
  const amb: Ambiente = x.ambiente === "homologacion" ? "homologacion" : ambienteArca();
  const sol = await solicitante(Number(x.razonSocialId), amb, x.origenTipo);
  if (!sol) return { ok: false, error: "Elegí una razón social conectada con ARCA (Configuración → ARCA)" };
  const l = leerSolicitud(x, sol.cuit);
  if (!l.ok) return l;
  const s = l.s, kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;
  const o = s.origen.tipo === "PLANTA" ? `la planta ${(s.origen as { planta: number }).planta}` : `el campo (provincia ${s.origen.codProvincia}, localidad ${s.origen.codLocalidad})`;
  return {
    ok: true,
    resumen: [
      `La emite ${sol.rs.nombre} (CUIT ${sol.cuit}) con la sucursal ${sol.sucursal} · sale de ${o}${s.correspondeRetiroProductor ? " · retiro del productor" : ""}`,
      `Grano ${s.carga.codGrano}, cosecha ${s.carga.cosecha} · bruto ${kg(s.carga.pesoBruto)} − tara ${kg(s.carga.pesoTara)} = neto ${kg(s.carga.pesoBruto - s.carga.pesoTara)}`,
      `Destino CUIT ${s.destino.cuit}${s.destino.esDestinoCampo ? " (campo)" : ` · planta ${s.destino.planta}`} · destinatario CUIT ${s.cuitDestinatario}`,
      `Transporte: CUIT ${s.transporte.cuitTransportista} · chofer CUIT ${s.transporte.cuitChofer} · patentes ${s.transporte.dominios.join(" / ")} · sale ${s.transporte.fechaHoraPartida.replace("T", " ")} · ${s.transporte.km} km · paga el flete CUIT ${s.transporte.cuitPagadorFlete}`,
      ...(Object.keys(s.intervinientes).length ? [`Intervinientes: ${Object.entries(s.intervinientes).map(([k, v]) => `${k.replace(/^cuit/, "")} ${v}`).join(" · ")}`] : []),
      s.transporte.noFumigada ? "Declara que la carga no fue fumigada" : "NO declara que la carga no fue fumigada",
    ],
  };
}
