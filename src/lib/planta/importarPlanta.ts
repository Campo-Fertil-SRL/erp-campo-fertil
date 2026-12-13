// FB-413: importación masiva de ingresos y egresos de planta desde la planilla de Excel (una hoja por cereal, con las
// mismas columnas que las pantallas). Lo que hay que reconocer (productor / titular, operación, campo → lote, silo,
// comprador) se elige una sola vez por nombre distinto; cada renglón se busca en Transporte por CTG (si no está el
// viaje, queda el aviso «Falta el viaje»); lo ya cargado (mismo CTG) se saltea. Al confirmar se guarda con el mismo
// servicio que la carga a mano (guardarIngreso / guardarEgreso), que vuelve a validar todo.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { guardarIngreso, numeroIngreso, type EntradaIngreso } from "./servicio";
import { guardarEgreso, numeroEgreso, type EntradaEgreso } from "./egresos";

export type TipoPlanilla = "ingreso" | "egreso";
type Celda = string | number | boolean | Date | null;

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sinDobles = (t: string) => norm(t).replace(/\s+/g, "").replace(/(.)\1+/g, "$1");
export const normCtg = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");

/** Columnas de cada planilla: clave interna → títulos posibles (normalizados; «^» = empieza con). */
const COLUMNAS: Record<TipoPlanilla, Record<string, string[]>> = {
  ingreso: {
    fecha: ["fecha"], fechaCP: ["fecha cp"], localidad: ["localidad"], romaneo: ["n romaneo", "romaneo"], cporte: ["c porte", "cporte", "c.porte"], ctg: ["ctg"],
    productor: ["productor"], transporte: ["transporte"], chofer: ["chofer"], campo: ["campo"], directo: ["directo"],
    kgDeclarado: ["kg declarado"], kgCMDecl: ["kg c merma declarado"], mermaDecl: ["mermas declaradas"], kgSM: ["kg s merma"], kgCM: ["kg c merma"], merma: ["merma"],
    hum: ["hum"], puntos: ["puntos"], ph: ["ph"], silo: ["silo"], factor: ["factor"], obs: ["observaciones"],
    paritaria: ["paritari", "paritaria"], secado: ["secado"], fumigacion: ["fumigacion"], tc: ["tc"], factura: ["n factura"],
  },
  egreso: {
    fecha: ["fecha"], romaneo: ["romaneo"], ctg: ["ctg"], cporte: ["cporte", "c porte"], contrato: ["contrato"], titular: ["titular cp", "titular"], chofer: ["chofer"],
    transporte: ["transporte"], destino: ["destino"], remitente: ["remitente com", "remitente comercial"], cupo: ["cupo"], entregador: ["entregador"], directo: ["directo"],
    netos: ["netos"], kgDecl: ["kg declarado"], hum: ["h egr"], ph: ["ph"], localidad: ["localidad"], obs: ["^observaciones"], descPuerto: ["desc puerto"], aplicados: ["aplicados"],
    humDesc: ["h de desc"], obsDesc: ["obs"], proteina: ["proteina"], factor: ["factor"], km: ["km"], tarifa: ["tarifa"], factura: ["factura"], vto: ["vto fac"], otros: ["otros"],
  },
};

export interface FilaPlanilla {
  n: number; hoja: string; cereal: string; productoId: number | null; v: Record<string, string>;
  /** de la base: ya cargado (mismo CTG) y el viaje de Transporte con ese CTG */
  yaCargado: string | null; viaje: string | null; viajeId: number | null; avisos: string[]; errores: string[];
}

const txtCelda = (c: Celda | undefined): string => {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  // Los decimales con coma: el sistema lee «0.808» como 808 (el punto es de miles)
  if (typeof c === "number") return Number.isInteger(c) ? String(c) : dec(Math.round(c * 10000) / 10000);
  const t = String(c).trim();
  // Fechas escritas como texto (dd/mm/aaaa); si no es una fecha válida, queda vacía
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return Number(m[1]) <= 31 && Number(m[2]) <= 12 ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
  return t;
};
const dec = (n: number) => String(n).replace(".", ",");
const numCelda = (t: string) => { if (!t) return null; const x = Number(t.replace(",", ".")); return Number.isNaN(x) ? null : x; };
/** La humedad / proteína viene como fracción (0,145 = 14,5 %) */
const pct = (t: string) => { const x = numCelda(t.replace("%", "").trim()); return x === null ? "" : dec(Math.round((x <= 2 ? x * 100 : x) * 100) / 100); };
/** Una fecha (aaaa-mm-dd) o vacío, si lo escrito no es una fecha */
const fechaOVacio = (t: string) => (/^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "");
/** El PH viene como fracción (0,808 = 80,8 kg/hl) */
const ph = (t: string) => { const x = numCelda(t); return x === null ? "" : dec(Math.round((x <= 2 ? x * 100 : x) * 100) / 100); };

/** Lee las hojas de cereal de la planilla: cada renglón con fecha, con sus columnas por clave. */
export async function leerPlanillaPlanta(hojas: { sheet: string; data: Celda[][] }[], tipo: TipoPlanilla) {
  const cereales = (await prisma.productoCarga.findMany({ where: { activo: true }, select: { id: true, nombre: true, esCereal: true } })).sort((a, b) => Number(b.esCereal) - Number(a.esCereal));
  const filas: FilaPlanilla[] = [];
  const ignoradas: string[] = [];
  for (const { sheet, data } of hojas) {
    const prod = cereales.find((p) => norm(p.nombre) === norm(sheet)) ?? cereales.find((p) => norm(sheet).startsWith(norm(p.nombre)) || norm(p.nombre).startsWith(norm(sheet)));
    const cab = (data?.[0] ?? []).map((c) => norm(txtCelda(c)));
    const iFecha = cab.indexOf("fecha");
    // Solo las hojas de movimientos (con Fecha y CTG); las demás (posición, campos, logística…) no se importan
    if (iFecha < 0 || !cab.includes("ctg")) continue;
    if (!prod) { ignoradas.push(`${sheet} (no hay un producto «${sheet}»: cargalo en Productos y volvé a subir la planilla)`); continue; }
    // Índice de cada columna (la primera que coincide; el 2° «PH» del egreso es el de la descarga)
    const idx: Record<string, number> = {};
    for (const [k, nombres] of Object.entries(COLUMNAS[tipo])) {
      const i = cab.findIndex((h) => nombres.some((n) => (n.startsWith("^") ? h.startsWith(n.slice(1)) : h === n)));
      if (i >= 0) idx[k] = i;
    }
    if (tipo === "egreso") { const i2 = cab.findIndex((h, i) => h === "ph" && i > (idx.ph ?? -1)); if (i2 >= 0) idx.phDesc = i2; }
    for (const [r, fila] of data.slice(1).entries()) {
      if (!(fila[iFecha] instanceof Date)) continue;
      const v: Record<string, string> = {};
      for (const [k, i] of Object.entries(idx)) v[k] = txtCelda(fila[i]);
      filas.push({ n: filas.length + 1, hoja: `${sheet} · fila ${r + 2}`, cereal: prod.nombre, productoId: prod.id, v, yaCargado: null, viaje: null, viajeId: null, avisos: [], errores: [] });
    }
  }
  return { filas, ignoradas };
}

/** Sugerencia de cliente para un nombre de la planilla (igual sin tildes / mayúsculas / letras dobles / orden de palabras). */
function sugerirCliente(nombre: string, clientes: { id: number; razonSocial: string }[]) {
  const n = norm(nombre), sd = sinDobles(nombre), set = n.split(" ").sort().join(" ");
  if (!n) return null;
  return clientes.find((c) => norm(c.razonSocial) === n) ?? clientes.find((c) => norm(c.razonSocial).split(" ").sort().join(" ") === set)
    ?? clientes.find((c) => sinDobles(c.razonSocial) === sd) ?? clientes.find((c) => norm(c.razonSocial).replace(/\b(s ?r ?l|s ?a|sas)\b/g, "").trim() === n.replace(/\b(s ?r ?l|s ?a|sas)\b/g, "").trim()) ?? null;
}

export interface Mapas {
  /** nombre normalizado de la planilla → id de cliente («» = sin reconocer) */
  clientes: Record<string, string>;
  /** productor (normalizado) → operación de sus ingresos (los de Campo Fértil, PROPIO) */
  operaciones: Record<string, string>;
  /** campo de la planilla (normalizado) → «loteId» (o «c:campoId») */
  lotes: Record<string, string>;
  /** silo de la planilla (normalizado) → id de silo; «*cereal» = silo por defecto de ese cereal (egresos que salen de la planta) */
  silos: Record<string, string>;
}

/** Vista previa: renglones con lo que ya está cargado y el viaje de cada CTG, y lo que hay que reconocer (con sugerencias). */
export async function prepararImportacionPlanta(tipo: TipoPlanilla, filas: FilaPlanilla[]) {
  const [clientes, lotes, silos, viajes, ya] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true }, select: { id: true, razonSocial: true, interno: true }, orderBy: { razonSocial: "asc" } }),
    prisma.lote.findMany({ where: { activo: true }, select: { id: true, nombre: true, campo: { select: { id: true, nombre: true } } }, orderBy: [{ campo: { nombre: "asc" } }, { nombre: "asc" }] }),
    prisma.siloPlanta.findMany({ where: { activo: true }, select: { id: true, nombre: true, productoId: true }, orderBy: { nombre: "asc" } }),
    prisma.viaje.findMany({ where: { estado: { not: "CANCELADO" }, cartaPorte: { not: null } }, select: { id: true, numero: true, cartaPorte: true, productoId: true, vaAPlanta: true, ingresoPlanta: { select: { id: true, anulado: true } } } }),
    tipo === "ingreso"
      ? prisma.ingresoPlanta.findMany({ where: { anulado: false }, select: { numero: true, ctg: true, fecha: true, kgSinMerma: true, productoId: true } })
      : prisma.egresoPlanta.findMany({ where: { anulado: false }, select: { numero: true, ctg: true, fecha: true, kgNetos: true, productoId: true } }),
  ]);
  const porCtg = new Map(viajes.filter((x) => x.cartaPorte).map((x) => [normCtg(x.cartaPorte!), x]));
  const vistos = new Set<string>();
  for (const f of filas) {
    const ctg = normCtg(f.v.ctg ?? "");
    const kg = tipo === "ingreso" ? numCelda(f.v.kgSM) ?? numCelda(f.v.directo) ?? numCelda(f.v.kgDeclarado) : numCelda(f.v.netos) ?? numCelda(f.v.directo);
    if (!kg) f.errores.push("Sin kilos");
    // Ya cargado: mismo CTG; sin CTG, misma fecha, cereal y kilos
    const previo = ya.find((x) => (ctg ? normCtg(x.ctg ?? "") === ctg : !x.ctg && x.fecha.toISOString().slice(0, 10) === f.v.fecha && x.productoId === f.productoId && ("kgSinMerma" in x ? x.kgSinMerma : x.kgNetos) === kg));
    if (previo) f.yaCargado = tipo === "ingreso" ? numeroIngreso(previo.numero) : numeroEgreso(previo.numero);
    else if (ctg && vistos.has(ctg)) f.yaCargado = "repetido en la planilla";
    if (ctg) vistos.add(ctg);
    // El viaje de Transporte con ese CTG (FB-413: avisa si falta)
    if (ctg) {
      const vj = porCtg.get(ctg);
      if (!vj) f.avisos.push("Falta el viaje en Transporte");
      else {
        f.viaje = `V-${String(vj.numero).padStart(5, "0")}`;
        if (tipo === "ingreso") {
          const libre = !vj.ingresoPlanta || vj.ingresoPlanta.anulado;
          if (vj.productoId !== f.productoId) f.avisos.push(`El viaje ${f.viaje} es de otro cereal: no se vincula`);
          else if (!vj.vaAPlanta) f.avisos.push(`El viaje ${f.viaje} no está marcado «Ingreso en planta»: no se vincula`);
          else if (!libre) f.avisos.push(`El viaje ${f.viaje} ya tiene un ingreso: no se vincula`);
          else f.viajeId = vj.id;
        }
      }
    }
  }
  // Lo que hay que reconocer (una sola vez por nombre)
  const distintos = (k: string) => [...new Map(filas.filter((f) => !f.yaCargado && f.v[k]).map((f) => [norm(f.v[k]), f.v[k]])).entries()]
    .map(([clave, nombre]) => ({ clave, nombre, filas: filas.filter((f) => !f.yaCargado && norm(f.v[k] ?? "") === clave).length }));
  const quien = tipo === "ingreso" ? "productor" : "titular";
  const sugCliente = (nombre: string) => { const c = sugerirCliente(nombre, clientes); return c ? String(c.id) : ""; };
  const personas = distintos(quien).map((x) => ({ ...x, sugerido: sugCliente(x.nombre) }));
  const compradores = tipo === "egreso" ? distintos("remitente").map((x) => ({ ...x, sugerido: sugCliente(x.nombre) })) : [];
  const sinCampo = filas.filter((f) => !f.yaCargado && !(f.v.campo ?? "").trim()).length;
  const campos = tipo === "ingreso" ? [...distintos("campo"), ...(sinCampo ? [{ clave: "", nombre: "(sin campo en la planilla)", filas: sinCampo }] : [])].map((x) => {
    const sd = x.clave ? sinDobles(x.nombre) : "#";
    const l = lotes.find((z) => sinDobles(z.nombre) === sd) ?? lotes.find((z) => sinDobles(`${z.campo.nombre} ${z.nombre}`) === sd);
    const c = l ? null : lotes.find((z) => sinDobles(z.campo.nombre) === sd);
    const personas = [...new Set(filas.filter((f) => !f.yaCargado && norm(f.v.campo ?? "") === x.clave).map((f) => norm(f.v.productor ?? "")))];
    return { ...x, sugerido: l ? String(l.id) : c ? `c:${c.campo.id}` : "", personas };
  }) : [];
  const silosArch = tipo === "ingreso" ? distintos("silo").map((x) => {
    const dig = x.nombre.replace(/\D/g, "");
    const s = silos.find((z) => norm(z.nombre) === norm(x.nombre)) ?? (dig ? silos.find((z) => z.nombre.replace(/\D/g, "") === dig) : undefined);
    return { ...x, sugerido: s ? String(s.id) : "" };
  }) : [];
  // Silo por defecto de cada cereal (egresos que salen de la planta: la planilla no dice de qué silo)
  const cerealesSilo = tipo === "egreso" ? [...new Set(filas.filter((f) => !f.yaCargado && !numCelda(f.v.directo)).map((f) => f.cereal))].map((c) => {
    const pid = filas.find((f) => f.cereal === c)?.productoId;
    const s = silos.filter((z) => z.productoId === pid);
    return { clave: `*${norm(c)}`, nombre: c, filas: filas.filter((f) => !f.yaCargado && f.cereal === c && !numCelda(f.v.directo)).length, sugerido: s.length === 1 ? String(s[0].id) : "" };
  }) : [];
  const internos = new Set(clientes.filter((c) => c.interno).map((c) => String(c.id)));
  return {
    filas,
    reconocer: { personas, compradores, campos, silos: [...silosArch, ...cerealesSilo] },
    opciones: {
      clientes: clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial, interno: c.interno })),
      lotes: [...new Map(lotes.map((l) => [`c:${l.campo.id}`, { valor: `c:${l.campo.id}`, etiqueta: `${l.campo.nombre} (todo el campo)` }])).values(), ...lotes.map((l) => ({ valor: String(l.id), etiqueta: `${l.campo.nombre} · ${l.nombre}` }))]
        .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta)),
      silos: silos.map((s) => ({ valor: String(s.id), etiqueta: s.nombre })),
      internos: [...internos],
    },
  };
}

/** Arma la entrada de un ingreso desde el renglón y lo elegido. */
function entradaIngreso(f: FilaPlanilla, m: Mapas, lotes: { id: number; campoId: number }[], internos: Set<string>): { x: EntradaIngreso | null; error?: string } {
  const v = f.v, productorId = m.clientes[norm(v.productor ?? "")] ?? "";
  if (!productorId) return { x: null, error: `Falta elegir el productor «${v.productor || "(vacío)"}»` };
  const propio = internos.has(productorId);
  const operacion = propio ? "PROPIO" : m.operaciones[norm(v.productor ?? "")] ?? "";
  if (!operacion) return { x: null, error: `Falta elegir la operación de «${v.productor}»` };
  const directoKg = numCelda(v.directo);
  const directo = !!directoKg && !numCelda(v.kgSM);
  const kgSM = numCelda(v.kgSM) ?? directoKg ?? numCelda(v.kgDeclarado);
  const merma = numCelda(v.merma) ?? (numCelda(v.kgSM) !== null && numCelda(v.kgCM) !== null ? numCelda(v.kgSM)! - numCelda(v.kgCM)! : 0);
  const t = kgSM ? kgSM / 1000 : 0;
  const hum = pct(v.hum), puntos = numCelda(v.puntos);
  // Los servicios vienen en U$D: se pasan a precio por tonelada (y el secado por tonelada y punto)
  const porT = (usd: string) => { const u = numCelda(usd); return u && t ? dec(Math.round((u / t) * 10000) / 10000) : ""; };
  const secado = numCelda(v.secado), humN = numCelda(hum), humFinal = humN !== null && puntos !== null ? dec(Math.round((humN - puntos) * 100) / 100) : "";
  let campoId = "", loteId = "", campoTexto = v.campo ?? "";
  const lc = m.lotes[norm(v.campo ?? "")] ?? "";
  if (propio && lc) {
    if (lc.startsWith("c:")) campoId = lc.slice(2);
    else { const l = lotes.find((z) => String(z.id) === lc); if (l) { loteId = String(l.id); campoId = String(l.campoId); } }
    if (campoId) campoTexto = "";
  }
  return { x: {
    fecha: v.fecha, fechaCartaPorte: fechaOVacio(v.fechaCP ?? "") || undefined, localidad: v.localidad, romaneo: v.romaneo, cartaPorte: v.cporte, ctg: v.ctg,
    productoId: String(f.productoId), productorId, operacion, campoId, loteId, campoTexto, viajeId: f.viajeId ? String(f.viajeId) : "",
    transporte: v.transporte, chofer: v.chofer, directo: directo ? "1" : "",
    kgDeclarado: v.kgDeclarado, kgConMermaDeclarado: v.kgCMDecl, mermaDeclarada: v.mermaDecl,
    kgSinMerma: kgSM ? String(Math.round(kgSM)) : "", mermaKg: String(Math.max(0, Math.round(merma ?? 0))), humedad: hum, humedadFinal: secado ? humFinal : "", ph: ph(v.ph), factor: v.factor,
    siloId: directo ? "" : m.silos[norm(v.silo ?? "")] ?? "", observaciones: v.obs,
    precioParitaria: porT(v.paritaria), precioSecado: secado && puntos && t ? dec(Math.round((secado / t / puntos) * 10000) / 10000) : "", precioFumigacion: porT(v.fumigacion),
    tipoCambio: v.tc, numeroFactura: v.factura,
  } };
}

/** Arma la entrada de un egreso desde el renglón y lo elegido. */
function entradaEgreso(f: FilaPlanilla, m: Mapas): { x: EntradaEgreso | null; error?: string } {
  const v = f.v, titularId = m.clientes[norm(v.titular ?? "")] ?? "";
  if (!titularId) return { x: null, error: `Falta elegir el titular «${v.titular || "(vacío)"}»` };
  const directoKg = numCelda(v.directo), directo = !!directoKg;
  const kgNetos = numCelda(v.netos) ?? directoKg;
  const silo = directo ? "" : m.silos[`*${norm(f.cereal)}`] ?? "";
  if (!directo && !silo) return { x: null, error: `Falta elegir de qué silo sale el ${f.cereal.toLowerCase()}` };
  return { x: {
    fecha: v.fecha, romaneo: v.romaneo, ctg: v.ctg, cartaPorte: v.cporte, contrato: v.contrato, compradorId: m.clientes[norm(v.remitente ?? "")] ?? "",
    productoId: String(f.productoId), titularId, directo: directo ? "1" : "",
    chofer: v.chofer, transporte: v.transporte, destino: v.destino, localidad: v.localidad, remitenteComercial: v.remitente, cupo: v.cupo, entregador: v.entregador,
    kgNetos: kgNetos ? String(Math.round(kgNetos)) : "", kgDeclarados: v.kgDecl, humedad: pct(v.hum), ph: ph(v.ph), observaciones: v.obs,
    kgDescargados: v.descPuerto, kgAplicados: v.aplicados, humedadDescarga: pct(v.humDesc), phDescarga: ph(v.phDesc), proteina: pct(v.proteina), factor: pct(v.factor), obsDescarga: v.obsDesc,
    km: v.km, tarifaFlete: v.tarifa, otrosFlete: v.otros, facturaFlete: v.factura, vtoFacturaFlete: fechaOVacio(v.vto),
    silos: silo && kgNetos ? { [silo]: String(Math.round(kgNetos)) } : {},
  } };
}

/** Confirmación: vuelve a revisar lo ya cargado y los viajes, y guarda cada renglón con el servicio de la carga a mano. */
export async function confirmarImportacionPlanta(tipo: TipoPlanilla, filasIn: FilaPlanilla[], mapas: Mapas, omitir: number[], usuarioId: number) {
  const { filas } = await prepararImportacionPlanta(tipo, filasIn.map((f) => ({ ...f, yaCargado: null, viaje: null, viajeId: null, avisos: [], errores: [] })));
  const [lotes, internos] = await Promise.all([
    prisma.lote.findMany({ select: { id: true, campoId: true } }),
    prisma.cliente.findMany({ where: { interno: true }, select: { id: true } }).then((x) => new Set(x.map((c) => String(c.id)))),
  ]);
  // FB-413: los clientes elegidos como «nuevo» se crean con el nombre de la planilla (uno por nombre)
  const nombreDe = (clave: string) => { for (const f of filas) for (const k of ["productor", "titular", "remitente"]) if (f.v[k] && norm(f.v[k]) === clave) return f.v[k].trim(); return clave; };
  for (const [clave, valor] of Object.entries(mapas.clientes)) {
    if (valor !== "nuevo") continue;
    const nombre = nombreDe(clave).slice(0, 200);
    const existe = await prisma.cliente.findFirst({ where: { razonSocial: { equals: nombre, mode: "insensitive" } } });
    const c = existe ?? await prisma.cliente.create({ data: { razonSocial: nombre } });
    if (!existe) await auditar({ usuarioId, operacion: "CREAR", modulo: "clientes", registroId: c.id, despues: { ...c, origen: "Importación de planilla de planta" } });
    mapas.clientes[clave] = String(c.id);
  }
  const saltear = new Set(omitir);
  let hechas = 0;
  const errores: string[] = [], avisos: string[] = [];
  for (const f of filas) {
    if (saltear.has(f.n) || f.yaCargado || f.errores.length) continue;
    const { x, error } = tipo === "ingreso" ? entradaIngreso(f, mapas, lotes, internos) : entradaEgreso(f, mapas);
    if (!x) { errores.push(`${f.hoja}: ${error}`); continue; }
    const r = tipo === "ingreso" ? await guardarIngreso(x as EntradaIngreso, null, usuarioId) : await guardarEgreso(x as EntradaEgreso, null, usuarioId);
    if (r.ok) { hechas++; if ("aviso" in r && r.aviso) avisos.push(`${f.hoja}: ${r.aviso}`); }
    else errores.push(`${f.hoja}: ${Object.values(r.errores).join(" · ")}`);
  }
  return { hechas, errores, avisos };
}

/** FB-413: ingresos y egresos con CTG que no tienen su viaje cargado en Transporte. */
export async function ctgSinViaje() {
  const [viajes, ing, egr] = await Promise.all([
    prisma.viaje.findMany({ where: { estado: { not: "CANCELADO" }, cartaPorte: { not: null } }, select: { cartaPorte: true } }),
    prisma.ingresoPlanta.findMany({ where: { anulado: false, ctg: { not: null } }, select: { id: true, numero: true, fecha: true, ctg: true, transporte: true, chofer: true, producto: { select: { nombre: true } }, productor: { select: { razonSocial: true } } }, orderBy: { fecha: "asc" } }),
    prisma.egresoPlanta.findMany({ where: { anulado: false, ctg: { not: null } }, select: { id: true, numero: true, fecha: true, ctg: true, transporte: true, chofer: true, producto: { select: { nombre: true } }, titular: { select: { razonSocial: true } } }, orderBy: { fecha: "asc" } }),
  ]);
  const hay = new Set(viajes.map((v) => normCtg(v.cartaPorte!)));
  const falta = (c: string | null) => !!c && !!normCtg(c) && !hay.has(normCtg(c));
  return [
    ...ing.filter((i) => falta(i.ctg)).map((i) => ({ tipo: "Ingreso", id: i.id, numero: numeroIngreso(i.numero), href: `/planta/ingresos/${i.id}`, fecha: i.fecha, ctg: i.ctg!, cereal: i.producto.nombre, quien: i.productor.razonSocial, transporte: [i.transporte, i.chofer].filter(Boolean).join(" · ") })),
    ...egr.filter((e) => falta(e.ctg)).map((e) => ({ tipo: "Egreso", id: e.id, numero: numeroEgreso(e.numero), href: `/planta/egresos/${e.id}`, fecha: e.fecha, ctg: e.ctg!, cereal: e.producto.nombre, quien: e.titular.razonSocial, transporte: [e.transporte, e.chofer].filter(Boolean).join(" · ") })),
  ].sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
}
