// FB-469: certificación electrónica de granos desde el ERP: certificado de depósito (primaria) sobre las cartas de
// porte con confirmación definitiva, retiro, transferencia y preexistente (F.1116/A en papel); calidad, PDF y anulación.
// Como en la carta de porte, cada certificado se guarda antes de mandarlo: si se corta la comunicación, se pregunta a
// ARCA por ese número de orden antes de emitir otro.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { ambienteArca, cuitValido, estadoCertificado, soloDigitos } from "./config";
import { ErrorArca } from "./wscpe";
import {
  anularCertificado, autorizarCertificado, buscarCtg, consultarCertificadoPorOrden, informarCalidad, ultimoNroOrdenCg,
  type CalidadCg, type CertificacionArca, type CtgCertificado, type RubroCalidad, type SolicitudCertificado,
} from "./wslpg";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const ent = (t: string | undefined) => { const v = (t ?? "").trim().replace(/\./g, ""); return /^\d+$/.test(v) ? Number(v) : null; };
// FB-475: con coma decimal (14,5) o con punto (14.5); el punto con grupos de 3 cifras es de miles (30.000)
const dec = (t: string | undefined) => {
  let v = (t ?? "").trim();
  if (!v) return null;
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  return Number.isFinite(Number(v)) ? Number(v) : null;
};
const dec0 = (t: string | undefined) => dec(t) ?? 0;

export const TIPOS_CERTIFICADO: Record<string, string> = { P: "Depósito (primaria)", R: "Retiro", T: "Transferencia", E: "Preexistente (F.1116/A)" };
export const ESTADOS_CERTIFICADO: Record<string, string> = { AC: "Activo", AN: "Anulado", PA: "Pendiente de anulación", ENVIANDO: "Sin respuesta de ARCA (se revisa sola)", ERROR: "No se emitió" };
export const GRADOS = ["G1", "G2", "G3", "FG", "F1", "F2", "F3"];

/** La razón social que certifica (depositario): con certificado de ARCA y los datos de certificación cargados. */
export async function depositario(razonSocialId: number) {
  const rs = await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } });
  if (!rs || !cuitValido(rs.cuit ?? "")) return { ok: false as const, error: "Elegí una razón social con CUIT válido" };
  const e = await estadoCertificado(rs.cuit!).catch(() => null);
  if (!e?.certificado?.coincide) return { ok: false as const, error: `${rs.nombre} no está conectada con ARCA (Configuración → ARCA)` };
  if (!rs.iibbCg || !rs.actividadCg) return { ok: false as const, error: `Cargá el N° de ingresos brutos y la actividad de depositario de ${rs.nombre} en Configuración → ARCA` };
  return { ok: true as const, rs, cuit: soloDigitos(rs.cuit), ptoEmision: rs.ptoEmisionCg ?? 1, iibb: rs.iibbCg, actividad: rs.actividadCg };
}

/** Razones sociales que pueden certificar (para elegir en las pantallas). */
export async function depositarios() {
  const rs = await prisma.razonSocial.findMany({ where: { activo: true, cuit: { not: null } }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }] });
  const out: { id: number; nombre: string; cuit: string; listo: boolean }[] = [];
  for (const r of rs) {
    if (!cuitValido(r.cuit ?? "")) continue;
    if (!(await estadoCertificado(r.cuit!).catch(() => null))?.certificado?.coincide) continue;
    out.push({ id: r.id, nombre: r.nombre, cuit: soloDigitos(r.cuit), listo: !!(r.iibbCg && r.actividadCg) });
  }
  return out;
}

function leerCalidad(x: Record<string, string | undefined>, pre = "cal_"): { ok: true; c: CalidadCg | null } | { ok: false; error: string } {
  const analisis = ent(x[`${pre}analisis`]), boletin = ent(x[`${pre}boletin`]);
  const grado = (x[`${pre}grado`] ?? "").trim().toUpperCase() || null, valorGrado = dec(x[`${pre}valorGrado`]), factor = dec(x[`${pre}factor`]), proteina = dec(x[`${pre}proteina`]);
  if (!analisis && !boletin && !grado && factor === null) return { ok: true, c: null };
  if (!analisis || !boletin) return { ok: false, error: "Para la calidad, cargá el N° de análisis de la muestra y el N° de boletín" };
  if (grado && !GRADOS.includes(grado)) return { ok: false, error: "El grado es G1, G2, G3, FG, F1, F2 o F3" };
  if (!grado && factor === null) return { ok: false, error: "Para la calidad, cargá el grado o el factor" };
  if (grado && ["G1", "G2", "G3"].includes(grado) && valorGrado !== null) return { ok: false, error: `Con el grado ${grado} no va valor de grado` };
  if (grado && ["FG", "F1", "F2", "F3"].includes(grado) && valorGrado === null) return { ok: false, error: `Con el grado ${grado} hay que cargar el valor de grado` };
  // FB-475: rubros del análisis (peso hectolítrico, proteínas…), cada uno con bonificación o rebaja
  const rubros: RubroCalidad[] = [];
  for (let i = 0; i < 8; i++) {
    const d = (x[`${pre}rubro_${i}_desc`] ?? "").trim();
    if (!d) continue;
    const p = dec(x[`${pre}rubro_${i}_pct`]), v = dec(x[`${pre}rubro_${i}_valor`]);
    if (p === null || p < 0 || p > 100) return { ok: false, error: `Revisá el % del rubro «${d}»` };
    if ((x[`${pre}rubro_${i}_valor`] ?? "").trim() && v === null) return { ok: false, error: `Revisá el importe del rubro «${d}»` };
    rubros.push({ descripcion: d, tipo: x[`${pre}rubro_${i}_tipo`] === "R" ? "R" : "B", porcentaje: p, valor: v ?? 0 });
  }
  return { ok: true, c: { analisisMuestra: analisis, nroBoletin: boletin, codGrado: grado, valorGrado, valorContProteico: proteina ?? 0, valorFactor: factor, rubros } };
}

/** Lee el formulario de cada tipo de certificado. */
export function leerSolicitudCertificado(x: Record<string, string | undefined>, d: { cuit: string; ptoEmision: number; iibb: string; actividad: number }): { ok: true; s: SolicitudCertificado; kg: number; coeOrigen: string | null } | { ok: false; error: string } {
  const tipo = (["P", "R", "T", "E"].includes(x.tipo ?? "") ? x.tipo : "") as SolicitudCertificado["tipo"];
  if (!tipo) return { ok: false, error: "Falta el tipo de certificado" };
  const codGrano = ent(x.codGrano), campania = ent(x.campania);
  if (!codGrano) return { ok: false, error: "Elegí el grano" };
  if (!campania || String(campania).length !== 4) return { ok: false, error: "La campaña va con 4 números (ej. 2526 para la 2025/26)" };
  const depositante = soloDigitos(x.cuitDepositante);
  if (!depositante || !cuitValido(depositante)) return { ok: false, error: "Revisá el CUIT del depositante (dueño del grano)" };
  const corredor = soloDigitos(x.cuitCorredor);
  if (corredor && !cuitValido(corredor)) return { ok: false, error: "Revisá el CUIT del corredor" };
  const propio = depositante === d.cuit;
  const base: SolicitudCertificado = {
    tipo, ptoEmision: d.ptoEmision, iibbDepositario: d.iibb, titularGrano: propio ? "P" : "T", cuitDepositante: depositante,
    iibbDepositante: x.iibbDepositante?.trim() || null, codGrano, campania, cuitCorredor: corredor || null, datosAdicionales: x.datosAdicionales?.trim().slice(0, 400) || null,
  };
  if (tipo === "P") {
    // un número mal escrito no se toma como cero
    const NUMEROS: Record<string, string> = { humedad: "la humedad", impSecado: "el importe de secado", mermaSecado: "la merma de secado", tarSecado: "la tarifa de secado", impZarandeo: "el importe de zarandeo", mermaZarandeo: "la merma de zarandeo", tarZarandeo: "la tarifa de zarandeo", montoAlmacenaje: "el almacenaje", montoAcarreo: "el acarreo", montoGastosGenerales: "los gastos generales", montoZarandeo: "el zarandeo", secadoDe: "la humedad de secado (de)", secadoA: "la humedad de secado (a)", montoSecado: "el secado", montoPuntoExceso: "el monto por punto de exceso", montoOtros: "otros", mermaVolatil: "la merma volátil" };
    for (const [k, v] of Object.entries(x)) {
      const campo = /^ctg_\d+_(\w+)$/.exec(k)?.[1] ?? k;
      if (NUMEROS[campo] && (v ?? "").trim() && dec(v) === null) return { ok: false, error: `Revisá ${NUMEROS[campo]}: «${v}» no es un número` };
    }
    const idx = [...new Set(Object.keys(x).flatMap((k) => /^ctg_(\d+)_incluir$/.exec(k)?.[1] ?? []))].filter((i) => x[`ctg_${i}_incluir`] === "1");
    if (!idx.length) return { ok: false, error: "Marcá al menos una carta de porte para certificar" };
    const ctgs: CtgCertificado[] = [];
    for (const i of idx) {
      const g = (k: string) => x[`ctg_${i}_${k}`];
      const ctg = soloDigitos(g("ctg")), peso = dec(g("peso"));
      if (!ctg || !peso || peso <= 0) return { ok: false, error: `Revisá los kilos de la carta de porte ${ctg || i}` };
      const c: CtgCertificado = { ctg, nroCartaPorte: (g("cp") ?? "").trim() || ctg, pesoNeto: peso, humedad: dec0(g("humedad")), importeSecado: dec0(g("impSecado")), mermaSecado: dec0(g("mermaSecado")), tarifaSecado: dec0(g("tarSecado")), importeZarandeo: dec0(g("impZarandeo")), mermaZarandeo: dec0(g("mermaZarandeo")), tarifaZarandeo: dec0(g("tarZarandeo")) };
      if (c.mermaSecado + c.mermaZarandeo >= c.pesoNeto) return { ok: false, error: `Las mermas de la carta de porte ${ctg} no pueden ser iguales o mayores que los kilos` };
      ctgs.push(c);
    }
    const cal = leerCalidad(x);
    if (!cal.ok) return cal;
    const volatil = dec0(x.mermaVolatil);
    const kg = Math.round(ctgs.reduce((a, c) => a + c.pesoNeto - c.mermaSecado - c.mermaZarandeo, 0) - volatil);
    if (kg <= 0) return { ok: false, error: "Los kilos a certificar (menos las mermas) tienen que ser más que cero" };
    return {
      ok: true, kg, coeOrigen: null,
      s: { ...base, primaria: {
        actividad: d.actividad, ctgs, descripcionTipoGrano: (x.descripcionGrano ?? "").trim().toUpperCase() || "GRANO",
        montoAlmacenaje: dec0(x.montoAlmacenaje), montoAcarreo: dec0(x.montoAcarreo), montoGastosGenerales: dec0(x.montoGastosGenerales), montoZarandeo: dec0(x.montoZarandeo),
        secadoDe: dec0(x.secadoDe), secadoA: dec0(x.secadoA), montoSecado: dec0(x.montoSecado), montoPorPuntoExceso: dec0(x.montoPuntoExceso), montoOtros: dec0(x.montoOtros),
        calidad: cal.c, mermaVolatil: volatil, formaDePago: x.formaDePago?.trim().slice(0, 20) || null,
      } },
    };
  }
  if (tipo === "R" || tipo === "T") {
    const coe = soloDigitos(x.coeDeposito), kg = ent(x.kilos);
    if (!coe) return { ok: false, error: "Elegí el certificado de depósito del que sale el grano" };
    if (!kg) return { ok: false, error: "Faltan los kilos" };
    const disp = ent(x.kilosDisponibles);
    if (disp !== null && kg > disp) return { ok: false, error: `El certificado tiene ${disp.toLocaleString("es-AR")} kg disponibles` };
    const receptor = soloDigitos(x.cuitReceptor);
    if (tipo === "T" && !receptor) return { ok: false, error: "En una transferencia, cargá el CUIT de quien recibe el grano" };
    if (receptor && !cuitValido(receptor)) return { ok: false, error: "Revisá el CUIT de quien recibe" };
    const ctg = soloDigitos(x.ctg);
    return { ok: true, kg, coeOrigen: coe, s: { ...base, retiroTransferencia: { coeDeposito: coe, kilos: kg, actividad: d.actividad, cuitReceptor: receptor || null, nroCartaPorte: x.cartaPorte?.trim() || null, ctg: ctg || null, causaJudicial: x.causaJudicial?.trim() || null } } };
  }
  const planta = ent(x.nroPlanta), tipoPre = ent(x.tipoPreexistente), nro = soloDigitos(x.nroPreexistente), cac = soloDigitos(x.cacPreexistente), fecha = (x.fechaPreexistente ?? "").trim(), kg = dec(x.kilos);
  if (!planta) return { ok: false, error: "Falta el N° de planta" };
  if (tipoPre === null) return { ok: false, error: "Elegí el tipo de certificado en papel" };
  if (!nro) return { ok: false, error: "Falta el número del certificado en papel" };
  if (!cac) return { ok: false, error: "Falta el CAC del certificado en papel" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "Falta la fecha de emisión del certificado en papel" };
  if (!kg || kg <= 0) return { ok: false, error: "Faltan los kilos" };
  return { ok: true, kg: Math.round(kg), coeOrigen: null, s: { ...base, preexistente: { nroPlanta: planta, tipo: tipoPre, nro, cac, fecha, kilos: kg } } };
}

async function registrar(id: number, c: CertificacionArca) {
  return prisma.certificadoGrano.update({
    where: { id },
    data: { coe: c.coe, estado: c.estado ?? "AC", error: null, ...(c.pesoNeto ? { kg: Math.round(c.pesoNeto) } : {}), resultado: JSON.parse(JSON.stringify({ ...c, pdf: undefined })) },
  });
}

async function resolverPendientes(cuit: string, pto: number) {
  const amb = ambienteArca();
  for (const p of await prisma.certificadoGrano.findMany({ where: { cuitDepositario: cuit, ambiente: amb, ptoEmision: pto, estado: "ENVIANDO" } })) {
    const c = await consultarCertificadoPorOrden(cuit, p.ptoEmision, p.nroOrden, amb);
    if (c) await registrar(p.id, c);
    else await prisma.certificadoGrano.update({ where: { id: p.id }, data: { estado: "ERROR", error: "ARCA no lo tiene: no se emitió" } });
  }
}

/** Emite el certificado en ARCA. */
export async function emitirCertificado(x: Record<string, string | undefined>, usuarioId: number): Promise<R<{ id: number; coe: string }>> {
  const d = await depositario(Number(x.razonSocialId));
  if (!d.ok) return d;
  const leido = leerSolicitudCertificado(x, d);
  if (!leido.ok) return leido;
  const amb = ambienteArca();
  try {
    await resolverPendientes(d.cuit, d.ptoEmision);
    // la misma carta de porte no se certifica dos veces desde el sistema
    if (leido.s.primaria) {
      const ctgs = leido.s.primaria.ctgs.map((c) => c.ctg);
      const ya = (await prisma.certificadoGrano.findMany({ where: { tipo: "P", ambiente: amb, estado: { notIn: ["ERROR", "AN"] } } }))
        .find((p) => ((p.datos as unknown as SolicitudCertificado).primaria?.ctgs ?? []).some((c) => ctgs.includes(c.ctg)));
      if (ya) return { ok: false, error: `Alguna de esas cartas de porte ya está en el certificado COE ${ya.coe ?? `${ya.ptoEmision}-${ya.nroOrden}`}` };
    }
    const nro = (await ultimoNroOrdenCg(d.cuit, d.ptoEmision, amb)) + 1;
    const data = { razonSocialId: d.rs.id, cuitDepositario: d.cuit, ambiente: amb, tipo: leido.s.tipo, ptoEmision: d.ptoEmision, nroOrden: nro, cuitDepositante: leido.s.cuitDepositante, codGrano: leido.s.codGrano, campania: leido.s.campania, kg: leido.kg, coeOrigen: leido.coeOrigen, datos: JSON.parse(JSON.stringify(leido.s)), usuarioId };
    // un intento que ARCA rechazó no usó el número: se reusa esa fila
    const previo = await prisma.certificadoGrano.findUnique({ where: { cuitDepositario_ambiente_ptoEmision_nroOrden: { cuitDepositario: d.cuit, ambiente: amb, ptoEmision: d.ptoEmision, nroOrden: nro } } });
    if (previo && previo.estado !== "ERROR") return { ok: false, error: `El número de orden ${d.ptoEmision}-${nro} ya está usado en el sistema (COE ${previo.coe ?? "—"}) y ARCA todavía no lo informa: probá de nuevo en unos minutos` };
    const p = previo
      ? await prisma.certificadoGrano.update({ where: { id: previo.id }, data: { ...data, estado: "ENVIANDO", coe: null, error: null, resultado: undefined } })
      : await prisma.certificadoGrano.create({ data });
    try {
      const c = await autorizarCertificado(d.cuit, leido.s, nro, amb);
      const g = await registrar(p.id, c);
      await auditar({ usuarioId, operacion: "CREAR", modulo: "planta", registroId: p.id, despues: { certificado: TIPOS_CERTIFICADO[g.tipo], coe: g.coe, kg: g.kg, depositante: g.cuitDepositante } });
      return { ok: true, id: p.id, coe: g.coe ?? "" };
    } catch (e) {
      if (e instanceof ErrorArca) {
        await prisma.certificadoGrano.update({ where: { id: p.id }, data: { estado: "ERROR", error: e.message.slice(0, 1000) } });
        return { ok: false, error: `ARCA no emitió el certificado: ${e.message}` };
      }
      const c = await consultarCertificadoPorOrden(d.cuit, d.ptoEmision, nro, amb).catch(() => null);
      if (c) { const g = await registrar(p.id, c); return { ok: true, id: p.id, coe: g.coe ?? "" }; }
      await prisma.certificadoGrano.update({ where: { id: p.id }, data: { error: (e as Error).message.slice(0, 1000) } });
      return { ok: false, error: `No hubo respuesta de ARCA (${(e as Error).message}). No se sabe si se emitió: la próxima vez que emitas se revisa solo.` };
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Informa (o corrige) la calidad de un certificado de depósito ya emitido. */
export async function informarCalidadCertificado(id: number, x: Record<string, string | undefined>, usuarioId: number): Promise<R> {
  const p = await prisma.certificadoGrano.findUnique({ where: { id } });
  if (!p?.coe || p.tipo !== "P" || p.estado !== "AC") return { ok: false, error: "La calidad se informa en un certificado de depósito activo" };
  const cal = leerCalidad(x);
  if (!cal.ok) return cal;
  if (!cal.c) return { ok: false, error: "Cargá los datos de calidad" };
  try {
    await informarCalidad(p.cuitDepositario, p.coe, cal.c, p.ambiente === "homologacion" ? "homologacion" : "produccion");
    await prisma.certificadoGrano.update({ where: { id }, data: { calidadEn: new Date(), datos: JSON.parse(JSON.stringify({ ...(p.datos as object), calidadInformada: cal.c })) } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: id, despues: { coe: p.coe, calidad: cal.c } });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Anulación: primero se solicita y después se confirma (ARCA lo pide en dos pasos). */
export async function anularCertificadoGrano(id: number, paso: "solicitar" | "confirmar", usuarioId: number): Promise<R<{ estado: string }>> {
  const p = await prisma.certificadoGrano.findUnique({ where: { id } });
  if (!p?.coe || !["AC", "PA"].includes(p.estado)) return { ok: false, error: "Solo se anula un certificado activo" };
  try {
    const estado = (await anularCertificado(p.cuitDepositario, p.coe, paso, p.ambiente === "homologacion" ? "homologacion" : "produccion")) || (paso === "confirmar" ? "AN" : "PA");
    await prisma.certificadoGrano.update({ where: { id }, data: { estado } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: id, antes: { coe: p.coe, estado: p.estado }, despues: { estado, paso } });
    return { ok: true, estado };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export interface CtgParaCertificar { ctg: string; nroCartaPorte: string; kilos: number; fecha: string | null; nroPlanta: number | null; ingreso: { id: number; numero: number; humedad: number | null; mermaKg: number; kgSinMerma: number } | null; certificado: string | null; /** FB-474: lo medido al confirmar el arribo */ arribo: { humedad: number; kgHumedad: number; kgZaranda: number; kgVolatil: number } | null }

/** Las cartas de porte confirmadas que ARCA deja certificar, con lo cargado en el ingreso del ERP y si ya se certificaron. */
export async function ctgsParaCertificar(cuitDepositario: string, x: { cuitDepositante: string; codGrano: number; campania: number; desde?: string | null; hasta?: string | null }): Promise<CtgParaCertificar[]> {
  const lista = await buscarCtg(cuitDepositario, x);
  const ings = lista.length ? await prisma.ingresoPlanta.findMany({ where: { ctg: { in: lista.map((c) => c.ctg) }, anulado: false } }) : [];
  const certs = await prisma.certificadoGrano.findMany({ where: { tipo: "P", ambiente: ambienteArca(), estado: { notIn: ["ERROR", "AN"] } } });
  const recs = lista.length ? await prisma.recepcionCpe.findMany({ where: { ctg: { in: lista.map((c) => c.ctg) } } }) : [];
  const certDe = (ctg: string) => certs.find((p) => ((p.datos as unknown as SolicitudCertificado).primaria?.ctgs ?? []).some((c) => c.ctg === ctg));
  return lista.map((c) => {
    const i = ings.find((z) => z.ctg === c.ctg);
    const cert = certDe(c.ctg);
    return {
      ctg: c.ctg, nroCartaPorte: c.nroCartaPorte ?? c.ctg, kilos: c.kilos, fecha: c.fechaConfirmacion, nroPlanta: c.nroPlanta,
      ingreso: i ? { id: i.id, numero: i.numero, humedad: i.humedad === null ? null : Number(i.humedad), mermaKg: i.mermaKg, kgSinMerma: i.kgSinMerma } : null,
      certificado: cert ? cert.coe ?? `${cert.ptoEmision}-${cert.nroOrden}` : null,
      arribo: (() => { const r = recs.find((z) => z.ctg === c.ctg); return r ? { humedad: Number(r.humedad), kgHumedad: r.kgHumedad, kgZaranda: r.kgZaranda, kgVolatil: r.kgVolatil + r.kgManipuleo } : null; })(),
    };
  });
}

const n2 = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

/**
 * FB-470: «Revisar sin emitir»: hace los mismos controles que la emisión y devuelve, en castellano, lo que se mandaría
 * a ARCA. No manda nada.
 */
export async function revisarCertificado(x: Record<string, string | undefined>): Promise<R<{ resumen: string[] }>> {
  const d = await depositario(Number(x.razonSocialId));
  if (!d.ok) return d;
  const l = leerSolicitudCertificado(x, d);
  if (!l.ok) return l;
  const s = l.s;
  const r: string[] = [
    `Certificado de ${TIPOS_CERTIFICADO[s.tipo].toLowerCase()} · lo emite ${d.rs.nombre} (CUIT ${d.cuit}, IIBB ${d.iibb}, punto de emisión ${d.ptoEmision}, actividad ${d.actividad})`,
    `Dueño del grano: CUIT ${s.cuitDepositante}${s.titularGrano === "P" ? " (grano propio)" : ""} · grano ${s.codGrano} · campaña ${s.campania}${s.cuitCorredor ? ` · corredor ${s.cuitCorredor}` : ""}`,
  ];
  if (s.primaria) {
    for (const c of s.primaria.ctgs) r.push(`CTG ${c.ctg}: ${n2(c.pesoNeto)} kg − merma secado ${n2(c.mermaSecado)} kg (humedad ${n2(c.humedad)} %) − merma zarandeo ${n2(c.mermaZarandeo)} kg`);
    const p = s.primaria;
    const serv = p.montoAlmacenaje + p.montoAcarreo + p.montoGastosGenerales + p.montoZarandeo + p.montoSecado + p.montoOtros;
    r.push(`Merma volátil: ${n2(p.mermaVolatil)} kg · servicios: $ ${n2(serv)}${p.calidad ? ` · calidad: grado ${p.calidad.codGrado ?? "—"}, factor ${p.calidad.valorFactor ?? "—"}` : " · calidad: se informa después"}`);
  }
  if (s.retiroTransferencia) { const t = s.retiroTransferencia; r.push(`Desde el certificado COE ${t.coeDeposito}${t.cuitReceptor ? ` · lo recibe CUIT ${t.cuitReceptor}` : ""}${t.ctg ? ` · CTG ${t.ctg}` : ""}`); }
  if (s.preexistente) { const e = s.preexistente; r.push(`Papel: tipo ${e.tipo}, N° ${e.nro}, CAC ${e.cac}, del ${e.fecha} · planta ${e.nroPlanta}`); }
  r.push(`Kilos a certificar: ${n2(l.kg)} kg`);
  return { ok: true, resumen: r };
}
