// Importación masiva de campos y lotes (FB-017) desde la planilla habitual de la empresa, aunque falten datos:
//   CAMPO/LOTE | HECTÁREAS | UBICACIÓN | (cultivo) | (ganado) | ING. AGRÓNOMO
// "EL RINCON 1", "EL RINCON 2"… = campo El Rincon, lotes 1, 2…; el cultivo crea la siembra de la campaña
// (ej. "Trigo 2026/2027"); "GANADO" = hectáreas del lote con ganado. Lo que falta queda marcado para completar.
// La confirmación vuelve a analizar todo contra la base (no confía en la vista previa) y guarda en una sola transacción.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero, campaniaValida } from "../validaciones";

export const MAX_FILAS_CAMPOS = 2000;

/** "Propio" / "Arrendado" (o alquilado) → PROPIO | ALQUILADO; otro texto se deja para marcarlo como error. */
function tenenciaDe(t: string | null): string | null {
  if (!t) return null;
  const n = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/arrend|alquil/.test(n)) return "ALQUILADO";
  if (/propi/.test(n)) return "PROPIO";
  return `?${t}`;
}

/** dd/mm/aaaa, aaaa-mm-dd o número de serie de Excel → fecha (UTC, sin hora). */
function fechaImport(t: string): Date | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t.trim());
  if (m) return new Date(Date.UTC(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[2]) - 1, Number(m[1])));
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return new Date(`${t.slice(0, 10)}T00:00:00Z`);
  if (/^\d{5}$/.test(t.trim())) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000);
  return null;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();
const titulo = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s).trim();
export const esGanado = (t: string) => /ganad|hacienda|vacun|vaca|novill|terner|cria|invernad|recria|tambo|pastoreo|potrero/.test(norm(t));

type Columna = "campo" | "lote" | "haCampo" | "hectareas" | "ubicacion" | "tenencia" | "propietario" | "vencimiento" | "actividad" | "haGanado" | "haCultivo" | "agronomo" | "campania" | "desde" | "observaciones";
const SINONIMOS: [Columna, RegExp][] = [
  // Superficie total del campo y del lote en columnas propias (FB-043)
  ["haCampo", /^(ha|has|hectareas?|superficie|sup) (total )?(del )?campo/],
  ["hectareas", /^(ha|has|hectareas?|superficie|sup) (del )?lote/],
  ["haGanado", /^(ha|has|hectareas?) (con )?(ganad|hacienda)/],
  ["haCultivo", /^(ha|has|hectareas?) (con )?(cultiv|sembrad|agric)/],
  ["campo", /^(campo( lote)?|campo\/lote|establecimiento|campo \/ lote)$/],
  ["lote", /^(lote|lotes|n(ro|umero)? (de )?lote|lote n)$/],
  ["hectareas", /^(hectare|has?$|superficie|sup$|sup )/],
  ["ubicacion", /^(ubicac|ubicacio|localidad|zona|lugar|paraje)/],
  ["propietario", /^(propietario|dueno|arrendador)/],
  ["tenencia", /^(tenencia|propio( |\/|$)|arrend|alquil|condicion)/],
  ["vencimiento", /^(venc|fin (del )?contrato)/],
  ["actividad", /^(cultivo|cereal|sembrado|siembra|actividad|uso|destino)/],
  ["haGanado", /^(ganad|hacienda)/],
  ["agronomo", /(agronom|ingeniero|^ing |responsable|asesor)/],
  ["campania", /^(campana|ciclo)/],
  ["desde", /^(desde|fecha desde|inicio|fecha de inicio|ganado desde)$/],
  ["observaciones", /^(observ|nota|coment)/],
];

export interface FilaCampo {
  n: number;
  campo: string;
  lote: string;
  hectareas: string | null; // del lote
  haCampo?: string | null; // superficie total del campo (FB-043)
  haRepetidas?: boolean; // la columna «Hectáreas» repetía el total del campo en cada lote: se tomó como del campo
  ubicacion: string | null;
  tenencia?: string | null; // PROPIO | ALQUILADO (arrendado)
  propietario?: string | null;
  vencimiento?: string | null; // vencimiento del contrato de arrendamiento

  cultivo: string | null;
  haCultivo: string | null;
  haGanado: string | null;
  agronomo: string | null;
  campania: string | null;
  desde?: string | null; // desde cuándo hay ganado (vacío = día de la importación)
  observaciones: string | null;
  errores: string[];
  avisos: string[];
}
export interface PreviaCampos { columnas: { titulo: string; uso: string }[]; filas: FilaCampo[]; resumen: string[] }

const NOMBRE_USO: Record<Columna, string> = { campo: "Campo (o campo + lote)", lote: "Lote", haCampo: "Hectáreas del campo", hectareas: "Hectáreas del lote", ubicacion: "Ubicación", tenencia: "Propio / arrendado", propietario: "Propietario", vencimiento: "Vencimiento del contrato", actividad: "Cultivo / ganado", haGanado: "Ganado", haCultivo: "Ha de cultivo", agronomo: "Ingeniero agrónomo", campania: "Campaña", desde: "Ganado desde", observaciones: "Observaciones" };

/** Ciclo agrícola vigente: desde junio, el que empieza ese año (ej. septiembre 2026 → 2026/2027). */
export function cicloActual(hoy = new Date()) {
  const y = hoy.getUTCFullYear();
  return hoy.getUTCMonth() >= 5 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}

/** "EL RINCON 3" → campo "El Rincon", lote "3"; "La Esperanza - Lote 2B" → "La Esperanza", "2B"; sin número → lote "Único". */
export function separarCampoLote(texto: string): { campo: string; lote: string } {
  const t = texto.trim().replace(/\s+/g, " ");
  const m = /^(.*?\S)(?:[\s\-_#.]+(?:lote|lt)\.?)?[\s\-_#.]*(\d+[a-z]?)$/i.exec(t);
  if (m && m[1].length >= 2 && /[a-z]/i.test(m[1])) return { campo: titulo(m[1]), lote: m[2].toUpperCase() };
  return { campo: titulo(t), lote: "Único" };
}

/** Asigna cada columna: por título y, las que no tienen título, por su contenido (nombres de cultivo o "ganado"). */
function detectarColumnas(encabezado: string[], datos: string[][], cultivos: string[]): (Columna | null)[] {
  const usados = new Set<Columna>();
  const cols = encabezado.map((h) => {
    const n = norm(h.replace(/\*/g, ""));
    if (!n) return null;
    const c = SINONIMOS.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null;
    if (c) usados.add(c);
    return c;
  });
  const cultivosN = cultivos.map(norm);
  encabezado.forEach((_, j) => {
    if (cols[j]) return;
    const valores = datos.map((f) => (f[j] ?? "").trim()).filter(Boolean);
    if (!valores.length) return;
    const actividad = valores.filter((v) => esGanado(v) || cultivosN.includes(norm(v)) || /^[a-zA-ZáéíóúÁÉÍÓÚñÑ ]{3,20}$/.test(v)).length;
    if (actividad === valores.length) {
      // Si ya hay columna de cultivo y esta es de ganado (o al revés), cada una cumple su función
      const soloGanado = valores.every(esGanado);
      const destino: Columna = soloGanado && usados.has("actividad") ? "haGanado" : !usados.has("actividad") ? "actividad" : "haGanado";
      if (!usados.has(destino)) { cols[j] = destino; usados.add(destino); }
    }
  });
  return cols;
}

/** Vista previa: lee la planilla, detecta columnas y analiza cada fila contra lo que ya existe. */
export async function prepararImportacionCampos(matriz: string[][]): Promise<PreviaCampos> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => c.trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const [enc, ...todas] = utiles;
  const resto = todas.filter(({ f }) => !f.some((c) => c.includes("borrar esta fila"))); // fila de ayuda de la planilla
  if (resto.length > MAX_FILAS_CAMPOS) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_CAMPOS}`);
  const cultivos = await prisma.cultivo.findMany({ select: { nombre: true } });
  const cols = detectarColumnas(enc.f, resto.map((r) => r.f), cultivos.map((c) => c.nombre));
  if (!cols.includes("campo")) {
    // Sin título reconocible: la primera columna con texto se toma como campo
    const j = enc.f.findIndex((_, k) => !cols[k]);
    if (j < 0) throw new Error("No se encontró la columna del campo (ej. “CAMPO/LOTE”)");
    cols[j] = "campo";
  }
  const val = (f: string[], c: Columna) => { const j = cols.indexOf(c); return j < 0 ? null : (f[j] ?? "").trim() || null; };
  const filas = resto.map(({ f, n }) => {
    const campoTxt = val(f, "campo") ?? "";
    const loteTxt = val(f, "lote");
    // Con columna "Lote": vacía = fila solo con datos del campo (ej. un campo exportado sin lotes). Sin columna: se separa del texto.
    const { campo, lote } = loteTxt ? { campo: titulo(campoTxt), lote: loteTxt.toUpperCase() } : cols.includes("lote") ? { campo: titulo(campoTxt), lote: "" } : separarCampoLote(campoTxt);
    const actividad = val(f, "actividad");
    const ganadoTxt = val(f, "haGanado");
    const fila: FilaCampo = {
      n, campo, lote, hectareas: val(f, "hectareas"), haCampo: val(f, "haCampo"), ubicacion: val(f, "ubicacion"), tenencia: tenenciaDe(val(f, "tenencia")), propietario: val(f, "propietario"), vencimiento: val(f, "vencimiento"), cultivo: null, haCultivo: val(f, "haCultivo"), haGanado: null,
      agronomo: val(f, "agronomo") ? titulo(val(f, "agronomo")!) : null, campania: val(f, "campania"), desde: val(f, "desde"), observaciones: val(f, "observaciones"), errores: [], avisos: [],
    };
    // Actividad: cultivo, ganado o ambos (columna de ganado con hectáreas o con la palabra "ganado")
    const ganadoEnActividad = actividad && esGanado(actividad);
    fila.cultivo = actividad && !ganadoEnActividad ? titulo(actividad) : null;
    if (ganadoTxt && parsearNumero(ganadoTxt) && parsearNumero(ganadoTxt) !== "NaN") fila.haGanado = ganadoTxt;
    else if (ganadoTxt || ganadoEnActividad) fila.haGanado = fila.cultivo ? null : fila.hectareas ?? "";
    if (ganadoTxt && !parsearNumero(ganadoTxt) && fila.cultivo) fila.avisos.push("tiene cultivo y ganado: indicá las ha de ganado en una columna “Ha ganado” (por ahora todo se toma como cultivo)");
    return fila;
  });
  if (!cols.includes("haCampo")) detectarHaDelCampo(filas);
  await analizar(filas);
  const usos = enc.f.map((t, j) => ({ titulo: t.trim() || "(sin título)", uso: cols[j] ? NOMBRE_USO[cols[j]!] : "no se usa" }));
  return { columnas: usos, filas, resumen: resumen(filas) };
}

/**
 * FB-043: si en una sola columna «Hectáreas» cada lote de un campo repite el mismo número (ej. 717 en los 7 lotes de
 * El Rincón) y lo sembrado + ganado del campo no lo supera, ese número es la superficie TOTAL del campo, no la de
 * cada lote: se pasa al campo y la superficie de los lotes queda para completar (nunca se suma 7 × 717).
 */
function detectarHaDelCampo(filas: FilaCampo[]) {
  const porCampo = new Map<string, FilaCampo[]>();
  for (const f of filas) if (f.campo && f.lote) porCampo.set(norm(f.campo), [...(porCampo.get(norm(f.campo)) ?? []), f]);
  const n = (t: string | null | undefined) => { const p = t ? parsearNumero(t) : null; return p && p !== "NaN" ? Number(p) : null; };
  for (const grupo of porCampo.values()) {
    const lotes = new Set(grupo.map((f) => norm(f.lote)));
    const conHa = grupo.filter((f) => n(f.hectareas) !== null);
    if (lotes.size < 2 || !conHa.length) continue;
    const v = n(conHa[0].hectareas)!;
    // Cada lote tiene que traer ese mismo número (las filas extra de otro cultivo del mismo lote pueden venir vacías)
    const lotesConV = new Set(conHa.filter((f) => Math.abs(n(f.hectareas)! - v) < 0.005).map((f) => norm(f.lote)));
    if (conHa.some((f) => Math.abs(n(f.hectareas)! - v) >= 0.005) || lotesConV.size !== lotes.size) continue;
    const usos = grupo.reduce((a, f) => a + (n(f.haCultivo) ?? 0) + (n(f.haGanado) ?? 0), 0);
    if (usos > 0 ? usos > v + 0.01 : lotes.size < 3) continue;
    for (const f of grupo) { f.haCampo = String(v); f.hectareas = null; f.haRepetidas = true; }
  }
}

type Num = { ok: true; v: Decimal | null } | { ok: false };
const numero = (t: string | null): Num => {
  if (t === null || t === "") return { ok: true, v: null };
  const p = parsearNumero(t);
  if (p === null) return { ok: true, v: null };
  if (p === "NaN" || Number(p) < 0) return { ok: false };
  return { ok: true, v: new Decimal(p) };
};

/** Valida y completa avisos de cada fila contra la base (también se usa al confirmar). */
async function analizar(filas: FilaCampo[]) {
  const [campos, cultivos, agronomos] = await Promise.all([
    prisma.campo.findMany({ include: { lotes: true, agronomo: true } }),
    prisma.cultivo.findMany(),
    prisma.agronomo.findMany(),
  ]);
  const agronomoDeCampo = new Map<string, string>();
  const conHectareas = new Set(filas.filter((f) => f.hectareas && f.lote).map((f) => `${norm(f.campo)}|${norm(f.lote)}`));
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = f.avisos.filter((a) => a.startsWith("tiene cultivo y ganado"));
    if (!f.campo) { f.errores.push("falta el nombre del campo"); continue; }
    if (!f.lote && (f.cultivo || f.haGanado !== null)) f.errores.push("falta el lote para cargar el cultivo o el ganado");
    if (!f.lote) f.avisos.push("sin lote: solo se usan los datos del campo (ubicación, agrónomo)");
    const ha = numero(f.hectareas), hg = numero(f.haGanado), hc = numero(f.haCultivo);
    if (!ha.ok) f.errores.push(`hectáreas inválidas “${f.hectareas}”`);
    if (!hg.ok) f.errores.push(`hectáreas de ganado inválidas “${f.haGanado}”`);
    if (!hc.ok) f.errores.push(`hectáreas de cultivo inválidas “${f.haCultivo}”`);
    if (ha.ok && hg.ok && ha.v && hg.v && hg.v.gt(ha.v)) f.errores.push("las ha de ganado superan las hectáreas del lote");
    if (f.haRepetidas) f.avisos.push(`las hectáreas (${f.haCampo}) se repiten en todos los lotes de ${f.campo}: se toman como superficie TOTAL del campo; la superficie de cada lote queda para completar`);
    else if (ha.ok && !ha.v && f.lote && !conHectareas.has(`${norm(f.campo)}|${norm(f.lote)}`)) f.avisos.push("sin hectáreas: el lote queda para completar");
    if (!numero(f.haCampo ?? null).ok) f.errores.push(`hectáreas del campo inválidas “${f.haCampo}”`);
    if (f.tenencia?.startsWith("?")) f.errores.push(`“${f.tenencia.slice(1)}” no es una tenencia válida (Propio o Arrendado)`);
    if (f.vencimiento && !fechaImport(f.vencimiento)) f.errores.push(`vencimiento del contrato “${f.vencimiento}” inválido (usá dd/mm/aaaa)`);
    if (f.tenencia === "ALQUILADO" && !f.vencimiento) f.avisos.push("arrendado sin vencimiento del contrato: completalo en la ficha del campo");
    if (f.desde && !fechaImport(f.desde)) f.errores.push(`fecha “${f.desde}” inválida (usá dd/mm/aaaa)`);
    if (f.campania && !campaniaValida(f.campania.replace(/^\D+/, "").trim())) f.errores.push(`campaña “${f.campania}” inválida (usá 2026/2027)`);
    const campo = campos.find((c) => norm(c.nombre) === norm(f.campo));
    if (campo) {
      const lote = campo.lotes.find((l) => norm(l.nombre) === norm(f.lote));
      f.avisos.push(lote ? `el lote ${f.lote} ya existe en ${campo.nombre}: se completan sus datos vacíos${f.cultivo ? " y se agrega el cultivo" : ""}` : `campo existente: se agrega el lote ${f.lote}`);
    }
    if (f.cultivo && !cultivos.some((c) => norm(c.nombre) === norm(f.cultivo!))) f.avisos.push(`cultivo nuevo “${f.cultivo}”: se crea`);
    if (f.agronomo && !agronomos.some((a) => norm(a.nombre) === norm(f.agronomo!))) f.avisos.push(`ingeniero agrónomo nuevo “${f.agronomo}”: se crea (completá su ficha después)`);
    if (!f.agronomo && !campo?.agronomoId) f.avisos.push("sin ingeniero agrónomo");
    const clave = norm(f.campo);
    const otraTenencia = filas.find((x) => x !== f && x.n > f.n && norm(x.campo) === clave && x.tenencia && f.tenencia && x.tenencia !== f.tenencia);
    if (otraTenencia) f.avisos.push(`la fila ${otraTenencia.n} dice ${otraTenencia.tenencia === "ALQUILADO" ? "arrendado" : "propio"} para el mismo campo: vale la última`);
    if (f.agronomo) {
      const prev = agronomoDeCampo.get(clave);
      if (prev && norm(prev) !== norm(f.agronomo)) f.avisos.push(`otro agrónomo para el mismo campo (${prev}): se usa ${prev}`);
      else agronomoDeCampo.set(clave, f.agronomo);
    }
    const k = `${clave}|${norm(f.lote)}|${norm(f.cultivo ?? (f.haGanado !== null ? "~ganado" : ""))}`;
    if (vistos.has(k)) f.avisos.push(`mismo campo, lote y actividad que la fila ${vistos.get(k)}: se suman las hectáreas`);
    else vistos.set(k, f.n);
  }
}

function resumen(filas: FilaCampo[]): string[] {
  const ok = filas.filter((f) => !f.errores.length);
  const campos = new Set(ok.map((f) => norm(f.campo)));
  const lotes = new Set(ok.map((f) => `${norm(f.campo)}|${norm(f.lote)}`));
  const conCultivo = ok.filter((f) => f.cultivo).length, conGanado = ok.filter((f) => f.haGanado !== null).length;
  return [`${campos.size} campo(s)`, `${lotes.size} lote(s)`, `${conCultivo} fila(s) con cultivo`, `${conGanado} fila(s) con ganado`];
}

export interface ResultadoCampos { campos: number; lotes: number; siembras: number; ganado: number; agronomos: number; cultivos: number; campanias: number; incompletos: number }

/** Guarda todo en una sola transacción. Las filas se vuelven a analizar contra la base: si alguna tiene error, no se guarda nada. */
export async function confirmarImportacionCampos(entrada: Omit<FilaCampo, "errores" | "avisos">[], usuarioId: number, hoy = new Date()): Promise<{ ok: true; r: ResultadoCampos } | { ok: false; errores: string[] }> {
  const filas: FilaCampo[] = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  await analizar(filas);
  const conError = filas.filter((f) => f.errores.length);
  if (conError.length) return { ok: false, errores: conError.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
  const r: ResultadoCampos = { campos: 0, lotes: 0, siembras: 0, ganado: 0, agronomos: 0, cultivos: 0, campanias: 0, incompletos: 0 };
  const cicloDefecto = cicloActual(hoy);
  await prisma.$transaction(async (tx) => {
    const cache = { agronomos: new Map<string, number>(), cultivos: new Map<string, number>(), campanias: new Map<string, { id: number; nombre: string }>() };
    const agronomoId = async (nombre: string) => {
      const k = norm(nombre);
      if (cache.agronomos.has(k)) return cache.agronomos.get(k)!;
      const todos = await tx.agronomo.findMany();
      let a = todos.find((x) => norm(x.nombre) === k);
      if (!a) { a = await tx.agronomo.create({ data: { nombre, revisar: true } }); r.agronomos++; await auditar({ usuarioId, operacion: "CREAR", modulo: "agronomos", registroId: a.id, despues: a }, tx); }
      cache.agronomos.set(k, a.id);
      return a.id;
    };
    const cultivoId = async (nombre: string) => {
      const k = norm(nombre);
      if (cache.cultivos.has(k)) return cache.cultivos.get(k)!;
      const todos = await tx.cultivo.findMany();
      let c = todos.find((x) => norm(x.nombre) === k);
      if (!c) { c = await tx.cultivo.create({ data: { nombre } }); r.cultivos++; }
      cache.cultivos.set(k, c.id);
      return c.id;
    };
    const campania = async (cultivo: string, cId: number, texto: string | null) => {
      const ciclo = texto ? texto.replace(/^\D+/, "").trim() : cicloDefecto;
      const k = `${cId}|${ciclo}`;
      if (cache.campanias.has(k)) return cache.campanias.get(k)!;
      const nombre = `${cultivo} ${ciclo}`;
      // La campaña del cultivo en ese ciclo o, si no hay, la campaña general del ciclo (sin cultivo)
      let c = await tx.campania.findFirst({ where: { OR: [{ cultivoId: cId, ciclo }, { nombre }] } })
        ?? await tx.campania.findFirst({ where: { cultivoId: null, OR: [{ ciclo }, { nombre: ciclo }] } });
      if (!c) { c = await tx.campania.create({ data: { nombre, ciclo, cultivoId: cId, estado: "EN_CURSO" } }); r.campanias++; await auditar({ usuarioId, operacion: "CREAR", modulo: "campanias", registroId: c.id, despues: c }, tx); }
      cache.campanias.set(k, { id: c.id, nombre: c.nombre });
      return { id: c.id, nombre: c.nombre };
    };

    // Agrupar por campo → lote
    const porCampo = new Map<string, FilaCampo[]>();
    for (const f of filas) { const k = norm(f.campo); porCampo.set(k, [...(porCampo.get(k) ?? []), f]); }
    for (const grupo of porCampo.values()) {
      const primero = grupo[0];
      const agNombre = grupo.find((f) => f.agronomo)?.agronomo ?? null;
      const agId = agNombre ? await agronomoId(agNombre) : null;
      const ubicacion = grupo.find((f) => f.ubicacion)?.ubicacion ?? null;
      // Tenencia y contrato: si el mismo campo trae valores distintos, vale la última fila (la agregada al final del archivo)
      const ultimo = <K extends "tenencia" | "propietario" | "vencimiento">(k: K) => [...grupo].reverse().find((f) => f[k])?.[k] ?? null;
      const tenencia = ultimo("tenencia");
      const propietario = ultimo("propietario");
      const vencTxt = ultimo("vencimiento");
      const vencimiento = vencTxt ? fechaImport(vencTxt) : null;
      let campo = (await tx.campo.findMany({ include: { lotes: true } })).find((c) => norm(c.nombre) === norm(primero.campo));
      if (!campo) {
        const c = await tx.campo.create({ data: { nombre: primero.campo, ubicacion, agronomoId: agId, tenencia: tenencia ?? "PROPIO", propietario, vencimientoContrato: vencimiento, revisar: true } });
        campo = { ...c, lotes: [] }; r.campos++;
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: c.id, despues: c }, tx);
      } else {
        // Campo existente: solo se completan datos vacíos (nunca se pisa lo cargado)
        // Tenencia y contrato: si el archivo los informa distintos, se actualizan (es un dato explícito del archivo)
        const data = {
          ...(!campo.ubicacion && ubicacion ? { ubicacion } : {}), ...(!campo.agronomoId && agId ? { agronomoId: agId } : {}), ...(!campo.propietario && propietario ? { propietario } : {}),
          ...(tenencia && tenencia !== campo.tenencia ? { tenencia } : {}),
          ...(vencimiento && vencimiento.getTime() !== campo.vencimientoContrato?.getTime() ? { vencimientoContrato: vencimiento } : {}),
        };
        if (Object.keys(data).length) { await tx.campo.update({ where: { id: campo.id }, data }); await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: campo.id, antes: { ubicacion: campo.ubicacion, agronomoId: campo.agronomoId, propietario: campo.propietario, tenencia: campo.tenencia, vencimientoContrato: campo.vencimientoContrato }, despues: data }, tx); campo = { ...campo, ...data }; }
      }
      // Superficie de lotes antes de importar: si la del campo era justo esa suma, se recalcula al final con los lotes nuevos
      const sumaAntes = campo.lotes.filter((l) => l.activo).reduce((a, l) => a + Number(l.superficie ?? 0), 0);
      const porLote = new Map<string, FilaCampo[]>();
      for (const f of grupo.filter((x) => x.lote)) { const k = norm(f.lote); porLote.set(k, [...(porLote.get(k) ?? []), f]); }
      for (const filasLote of porLote.values()) {
        const nombre = filasLote[0].lote;
        // Suma de lo informado (las filas de otros cultivos del mismo lote pueden dejar las hectáreas vacías); null si no hay nada
        const suma = (xs: (string | null)[]) => { const v = xs.filter((x): x is string => !!x); return v.length ? v.reduce((a, x) => a.add(new Decimal(parsearNumero(x)!)), new Decimal(0)) : null; };
        const superficie = suma(filasLote.map((f) => f.hectareas));
        const conGanado = filasLote.filter((f) => f.haGanado !== null);
        const haGanado = conGanado.length ? suma(conGanado.map((f) => f.haGanado || f.hectareas)) : null;
        let lote = campo.lotes.find((l) => norm(l.nombre) === norm(nombre));
        const incompleto = superficie === null;
        if (!lote) {
          lote = await tx.lote.create({ data: { campoId: campo.id, nombre, superficie: superficie?.toString() ?? null, revisar: incompleto, observaciones: filasLote.map((f) => f.observaciones).filter(Boolean).join(" · ") || null } });
          r.lotes++; if (incompleto) r.incompletos++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, despues: lote }, tx);
        } else {
          const data = lote.superficie === null && superficie ? { superficie: superficie.toString() } : {};
          if (Object.keys(data).length) { lote = await tx.lote.update({ where: { id: lote.id }, data }); await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, despues: data }, tx); }
        }
        // Ganado del lote → período desde la fecha indicada o desde hoy, sin fin (FB-019). No se duplica si ya hay ganado vigente.
        if (haGanado && haGanado.gt(0)) {
          const desde = fechaImport(conGanado.find((f) => f.desde)?.desde ?? "") ?? new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()));
          const vigente = await tx.usoGanadero.findFirst({ where: { loteId: lote.id, activo: true, OR: [{ hasta: null }, { hasta: { gt: desde } }] } });
          if (!vigente) {
            const ug = await tx.usoGanadero.create({ data: { loteId: lote.id, hectareas: haGanado.toString(), desde, usuarioId, observaciones: "Importado" } });
            r.ganado++;
            await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, despues: { ganado: ug } }, tx);
          }
        }
        // Cultivos del lote → siembras de la campaña del ciclo (una por cultivo; las ha se suman)
        const porCultivo = new Map<string, FilaCampo[]>();
        for (const f of filasLote.filter((x) => x.cultivo)) { const k = norm(f.cultivo!); porCultivo.set(k, [...(porCultivo.get(k) ?? []), f]); }
        for (const fs of porCultivo.values()) {
          const cultivo = fs[0].cultivo!;
          const cId = await cultivoId(cultivo);
          // Ya cargado en el lote para ese ciclo (en cualquier campaña del ciclo): no se duplica
          const cicloFila = fs[0].campania ? fs[0].campania.replace(/^\D+/, "").trim() : cicloDefecto;
          if (await tx.siembra.findFirst({ where: { loteId: lote.id, cultivoId: cId, activo: true, campania: { OR: [{ ciclo: cicloFila }, { nombre: { endsWith: cicloFila } }] } } })) continue;
          const camp = await campania(cultivo, cId, fs[0].campania);
          const ha = fs.reduce((a, f) => {
            const tot = f.hectareas ? new Decimal(parsearNumero(f.hectareas)!) : null;
            const ex = f.haCultivo ? new Decimal(parsearNumero(f.haCultivo)!) : tot ? tot.sub(f.haGanado ? new Decimal(parsearNumero(f.haGanado) ?? 0) : 0) : null;
            return ex ? a.add(ex) : a;
          }, new Decimal(0));
          if (await tx.siembra.findFirst({ where: { campaniaId: camp.id, loteId: lote.id, cultivoId: cId } })) continue; // ya estaba cargada: no se duplica
          const s = await tx.siembra.create({ data: { nombre: `${camp.nombre} · ${campo.nombre} · ${lote.nombre} · ${cultivo}`, campaniaId: camp.id, loteId: lote.id, cultivoId: cId, superficieSembrada: ha.toString(), estado: "SEMBRADA", observaciones: ha.isZero() ? "Importada sin hectáreas: completar" : null } });
          r.siembras++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "siembras", registroId: s.id, despues: s }, tx);
        }
      }
      // Superficie del campo: si no estaba cargada, la de una fila sin lote (hectáreas del campo) o la suma de sus lotes (si todos la tienen)
      const lotes = await tx.lote.findMany({ where: { campoId: campo.id, activo: true } });
      const sumaDespues = lotes.reduce((a, l) => a + Number(l.superficie ?? 0), 0);
      if (campo.superficieTotal !== null && sumaAntes > 0 && Math.abs(Number(campo.superficieTotal) - sumaAntes) < 0.01 && Math.abs(sumaDespues - sumaAntes) >= 0.01) {
        await tx.campo.update({ where: { id: campo.id }, data: { superficieTotal: String(sumaDespues) } });
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: campo.id, antes: { superficieTotal: campo.superficieTotal }, despues: { superficieTotal: sumaDespues } }, tx);
      }
      if (campo.superficieTotal === null) {
        const haCampo = grupo.find((f) => !f.lote && f.hectareas && parsearNumero(f.hectareas) !== "NaN")?.hectareas;
        const completos = lotes.length > 0 && lotes.every((l) => l.superficie !== null);
        const total = haCampo ? new Decimal(parsearNumero(haCampo)!) : completos ? lotes.reduce((a, l) => a.add(l.superficie!.toString()), new Decimal(0)) : null;
        const incompleto = total === null || !(campo.agronomoId ?? agId) || (campo.tenencia === "ALQUILADO" && !campo.vencimientoContrato);
        await tx.campo.update({ where: { id: campo.id }, data: { superficieTotal: total?.toString() ?? null, revisar: incompleto } });
        if (incompleto) r.incompletos++;
      }
      // Hectáreas del campo informadas en su columna (o repetidas en cada lote): es un dato explícito del archivo,
      // así que si difiere de lo cargado se actualiza (y queda auditado), como la tenencia (FB-043)
      const haCampoTxt = grupo.find((f) => f.haCampo && parsearNumero(f.haCampo) && parsearNumero(f.haCampo) !== "NaN")?.haCampo;
      if (haCampoTxt) {
        const nueva = new Decimal(parsearNumero(haCampoTxt)!);
        const actual = await tx.campo.findUniqueOrThrow({ where: { id: campo.id } });
        // Solo si el archivo trae un valor distinto al que tenía el campo ANTES de importar (un archivo exportado
        // y reimportado con lotes nuevos no deshace el recálculo por la suma de los lotes)
        const antes = campo.superficieTotal === null ? null : new Decimal(campo.superficieTotal.toString());
        if (nueva.gt(0) && (antes === null || !nueva.eq(antes)) && (actual.superficieTotal === null || !nueva.eq(actual.superficieTotal.toString()))) {
          await tx.campo.update({ where: { id: campo.id }, data: { superficieTotal: nueva.toString() } });
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: campo.id, antes: { superficieTotal: actual.superficieTotal }, despues: { superficieTotal: nueva.toString() } }, tx);
        }
      }
    }
  }, { timeout: 120000 });
  return { ok: true, r };
}

/**
 * Exportación de campos y lotes en el MISMO formato que la importación (FB-020): una fila por lote y cultivo del ciclo
 * vigente, con el ganado de hoy. Se completa en Excel (agregando filas de lotes) y se vuelve a importar: lo que ya
 * existe no se duplica y solo se completan los datos vacíos.
 */
export const COLUMNAS_EXPORTACION = ["Campo", "Lote", "Ha campo", "Ha lote", "Ubicación", "Propio / arrendado", "Propietario", "Vencimiento contrato", "Cultivo", "Ha cultivo", "Campaña", "Ha ganado", "Ganado desde", "Ing. agrónomo", "Observaciones"];
export async function exportarCamposLotes(hoy = new Date()): Promise<string[][]> {
  const ciclo = cicloActual(hoy);
  const dia = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()));
  const campos = await prisma.campo.findMany({
    where: { activo: true }, orderBy: { nombre: "asc" },
    include: {
      agronomo: true,
      lotes: {
        where: { activo: true }, orderBy: { nombre: "asc" },
        include: {
          siembras: { where: { activo: true, campania: { OR: [{ ciclo }, { nombre: { endsWith: ciclo } }] } }, include: { cultivo: true, campania: true }, orderBy: { cultivoId: "asc" } },
          usosGanaderos: { where: { activo: true, desde: { lte: dia }, OR: [{ hasta: null }, { hasta: { gt: dia } }] }, orderBy: { desde: "asc" } },
        },
      },
    },
  });
  const n = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString().replace(".", ","));
  const f = (d: Date | null | undefined) => (d ? `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}` : "");
  const filas: string[][] = [];
  for (const c of campos) {
    const base = (lote: string) => [c.nombre, lote];
    const fin = [c.agronomo?.nombre ?? ""];
    const tenencia = [c.tenencia === "ALQUILADO" ? "Arrendado" : "Propio", c.propietario ?? "", f(c.vencimientoContrato)];
    if (!c.lotes.length) { filas.push([...base(""), n(c.superficieTotal), "", c.ubicacion ?? "", ...tenencia, "", "", "", "", "", ...fin, c.observaciones ?? ""]); continue; }
    for (const l of c.lotes) {
      const ganado = l.usosGanaderos.reduce((a, u) => a + Number(u.hectareas), 0);
      const desde = l.usosGanaderos[0]?.desde ?? null;
      const siembras = l.siembras.length ? l.siembras : [null];
      siembras.forEach((s, i) => filas.push([
        ...base(l.nombre), n(c.superficieTotal), i === 0 ? n(l.superficie) : "", c.ubicacion ?? "", ...tenencia,
        s?.cultivo.nombre ?? "", s ? n(s.superficieSembrada) : "", s?.campania.ciclo ?? (s ? s.campania.nombre : ""),
        i === 0 && ganado ? String(ganado).replace(".", ",") : "", i === 0 && ganado ? f(desde) : "", ...fin, i === 0 ? l.observaciones ?? "" : "",
      ]));
    }
  }
  return filas;
}
