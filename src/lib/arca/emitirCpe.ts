// FB-465: emitir la carta de porte automotor desde el ERP (de un egreso de planta o de un ingreso que sale del campo),
// anularla, y confirmar el arribo y la confirmación definitiva de lo que recibe la planta. Cada emisión se guarda antes
// de mandarla: si se corta la comunicación, la próxima vez se pregunta a ARCA por ese número de orden (manual 1.3) y
// nunca se emite otra carta de porte por la misma carga sin saberlo.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { ambienteArca, cuitValido, estadoCertificado, soloDigitos, type Ambiente } from "./config";
import { consultarCtg, ErrorArca, type CartaPorteArca } from "./wscpe";
import { anularCpe, autorizarCpeAutomotor, confirmacionDefinitiva, confirmarArribo, consultarPorOrden, INTERVINIENTES, MOTIVOS_ANULACION, ultimoNroOrden, type SolicitudCpe } from "./wscpeEmision";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const ent = (t: string | undefined) => { const v = (t ?? "").trim().replace(/\./g, ""); return /^\d+$/.test(v) ? Number(v) : null; };
const dec = (t: string | undefined) => { const v = (t ?? "").trim().replace(/\./g, "").replace(",", "."); return v && Number.isFinite(Number(v)) ? Number(v) : null; };
const DOMINIO = /^([A-Z]{3}\d{3}|[A-Z]{2}\d{3}[A-Z]{2})$/;

/** La razón social que emite, con el certificado de ARCA cargado y su sucursal (vacía = 1). */
async function solicitante(razonSocialId: number, amb: Ambiente) {
  const rs = await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } });
  if (!rs || !cuitValido(rs.cuit ?? "")) return null;
  const e = await estadoCertificado(rs.cuit!, amb).catch(() => null);
  return e?.certificado?.coincide ? { rs, cuit: soloDigitos(rs.cuit), sucursal: rs.sucursalCpe ?? 1 } : null;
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
  const sol = await solicitante(Number(x.razonSocialId), amb);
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
    const p = await prisma.cartaPorteEmitida.create({ data: { razonSocialId: sol.rs.id, cuitSolicitante: sol.cuit, ambiente: amb, sucursal: sol.sucursal, nroOrden: nro, origen: leido.s.origen.tipo, egresoId, ingresoId, datos: JSON.parse(JSON.stringify(leido.s)), usuarioId } });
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

/** Para confirmar una carta de porte recibida: la razón social que es destinataria (con certificado) y sus números. */
async function cartaRecibida(ingresoId: number) {
  const i = await prisma.ingresoPlanta.findFirst({ where: { id: ingresoId, anulado: false } });
  if (!i?.ctg) throw new Error("El ingreso no tiene CTG cargado");
  const rs = await prisma.razonSocial.findMany({ where: { activo: true, cuit: { not: null } }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }] });
  const conCert: string[] = [];
  for (const r of rs) if (cuitValido(r.cuit ?? "") && (await estadoCertificado(r.cuit!).catch(() => null))?.certificado?.coincide) conCert.push(soloDigitos(r.cuit));
  if (!conCert.length) throw new Error("Ninguna razón social está conectada con ARCA (Configuración → ARCA)");
  let c: CartaPorteArca | null = null, rep = conCert[0];
  for (const cu of conCert) { try { c = await consultarCtg(cu, i.ctg); rep = cu; break; } catch (e) { if (!(e instanceof ErrorArca)) throw e; } }
  if (!c || c.sucursal === null || c.nroOrden === null) throw new Error(`ARCA no encontró la carta de porte con CTG ${i.ctg}`);
  const dest = c.cuitDestinatario ?? c.destino.cuit;
  const solicitanteCuit = conCert.find((x) => x === dest) ?? rep;
  if (dest && !conCert.includes(dest)) throw new Error(`El destinatario de esa carta de porte (CUIT ${dest}) no es una razón social conectada con ARCA: la confirma el destinatario`);
  return { i, c, rep: solicitanteCuit };
}

export async function confirmarArriboIngreso(ingresoId: number, usuarioId: number): Promise<R<{ estado: string }>> {
  try {
    const { i, c, rep } = await cartaRecibida(ingresoId);
    if (c.estado !== "AC") return { ok: false, error: `La carta de porte está «${c.estadoNombre}»: el arribo se confirma cuando está activa` };
    const estado = await confirmarArribo(rep, rep, c.sucursal!, c.nroOrden!);
    await prisma.ingresoPlanta.update({ where: { id: i.id }, data: { cpeArriboEn: new Date() } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, despues: { ctg: i.ctg, arcaArribo: estado } });
    return { ok: true, estado };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function confirmarDefinitivaIngreso(ingresoId: number, x: { pesoBruto?: string; pesoTara?: string; cuitRecibidor?: string }, usuarioId: number): Promise<R<{ estado: string }>> {
  const bruto = ent(x.pesoBruto), tara = ent(x.pesoTara);
  if (!bruto || !tara || bruto <= tara) return { ok: false, error: "Revisá el peso bruto y la tara de la descarga (en kg; el bruto tiene que ser mayor que la tara)" };
  const rec = soloDigitos(x.cuitRecibidor);
  if (rec && !cuitValido(rec)) return { ok: false, error: "El CUIT del representante recibidor no es válido" };
  try {
    const { i, c, rep } = await cartaRecibida(ingresoId);
    if (c.estado !== "CF") return { ok: false, error: `La carta de porte está «${c.estadoNombre}»: primero hay que confirmar el arribo` };
    const estado = await confirmacionDefinitiva(rep, rep, c.sucursal!, c.nroOrden!, bruto, tara, rec || null);
    await prisma.ingresoPlanta.update({ where: { id: i.id }, data: { cpeDefinitivaEn: new Date(), cpeBrutoDescarga: bruto, cpeTaraDescarga: tara } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, despues: { ctg: i.ctg, arcaConfirmacionDefinitiva: estado, bruto, tara } });
    return { ok: true, estado };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
