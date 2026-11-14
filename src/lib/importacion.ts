// Importación de maestros desde Excel (.xlsx) o CSV: plantilla, lectura, vista previa con errores por fila
// y confirmación. La confirmación vuelve a validar TODO en el servidor (nunca confía en la vista previa)
// y crea cada registro con el mismo servicio (y la misma auditoría) que el alta manual.
import readXlsxFile from "read-excel-file/node";
import type { CampoDef, EntidadDef } from "./entidades/tipos";
import { prisma } from "./db";
import { completarVacios, crear, delegate, etiquetaDe, includeRelaciones, opcionesRelaciones } from "./entidades/servicio";
import { valoresIniciales } from "./entidades/presentacion";
import { fecha } from "./formato";
import { formatearCuit } from "./validaciones";
import { validarEntidad, type Valores } from "./entidades/validacion";

export const MAX_FILAS = 2000;

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Campos que se pueden importar (los calculados por el sistema se omiten). */
export function camposImportables(def: EntidadDef): CampoDef[] {
  return def.campos.filter((c) => !c.soloLectura && !(c.soloAlta && c.ayuda?.toLowerCase().includes("calcula")));
}

/** Plantilla CSV (separador ;, lista para abrir con Excel) con los títulos de las columnas y una fila de ayuda. */
export function plantillaCsv(def: EntidadDef): string {
  const campos = camposImportables(def);
  const celda = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const ayuda = campos.map((c) => {
    if (c.tipo === "opcion") return `Una de: ${c.opciones?.map((o) => o.etiqueta).join(" / ")}`;
    if (c.tipo === "relacion") return `Nombre tal como figura en el sistema`;
    if (c.tipo === "fecha") return "dd/mm/aaaa";
    if (c.tipo === "booleano") return "Sí / No";
    if (["decimal", "dinero", "porcentaje", "entero"].includes(c.tipo)) return "Número (ej. 1234,5)";
    return c.placeholder ?? "";
  });
  return "﻿" + [campos.map((c) => celda(`${c.etiqueta}${c.requerido ? " *" : ""}`)).join(";"), ayuda.map((a) => celda(`(${a || "texto"}) — borrar esta fila`)).join(";")].join("\r\n") + "\r\n";
}

/** Lee un CSV (separador ; o , detectado solo, con comillas) como matriz de textos. */
export function leerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, "");
  const primera = t.split(/\r?\n/, 1)[0] ?? "";
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ";" : ",";
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') { celda += '"'; i++; }
      else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(celda); celda = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      fila.push(celda); filas.push(fila); fila = []; celda = "";
    } else celda += ch;
  }
  if (celda !== "" || fila.length) { fila.push(celda); filas.push(fila); }
  return filas;
}

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

const normHoja = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Lee el archivo subido (xlsx o csv) como matriz de textos. En un Excel con varias hojas (la planilla de carga)
 * se toma la hoja con el nombre indicado; si no hay una con ese nombre, la primera.
 */
export async function leerArchivo(nombre: string, datos: Buffer, hoja?: string | null): Promise<string[][]> {
  if (/\.xlsx$/i.test(nombre)) {
    const hojas = await readXlsxFile(datos);
    const elegida = (hoja ? hojas.find((h) => normHoja(h.sheet) === normHoja(hoja)) : null)
      ?? (hojas.some((h) => normHoja(h.sheet) === "instrucciones") && hoja ? null : hojas.find((h) => normHoja(h.sheet) !== "instrucciones") ?? hojas[0]);
    if (!elegida) throw new Error(`Este archivo es la planilla de carga pero no tiene la hoja «${hoja}». Subilo en el módulo que corresponde a la hoja que completaste.`);
    return elegida.data.map((fila) => fila.map((v) => (v === null || v === undefined ? "" : v instanceof Date ? fechaIso(v) : String(v))));
  }
  if (/\.(csv|txt)$/i.test(nombre)) {
    // Excel en Windows guarda los CSV en ANSI (Windows-1252) salvo que se elija UTF-8.
    const utf8 = datos.toString("utf8");
    return leerCsv(utf8.includes("�") ? new TextDecoder("windows-1252").decode(datos) : utf8);
  }
  throw new Error("Formato no admitido: subí un archivo de Excel (.xlsx) o CSV (.csv)");
}

export interface FilaImportacion {
  n: number; // número de fila en el archivo
  valores: Valores;
  errores: Record<string, string>;
  /** Registro ya cargado (reconocido por patente, CUIT o nombre): solo se completan sus datos vacíos. */
  existente?: { completa: string[]; distintos: string[] };
}
export interface Previa {
  columnas: { titulo: string; campo: string | null }[];
  faltantes: string[]; // campos obligatorios sin columna
  filas: FilaImportacion[];
}

/** Traduce un texto a la opción, relación, fecha o booleano que espera el formulario. */
function convertir(c: CampoDef, texto: string, relaciones: Record<string, { valor: string; etiqueta: string }[]>): { valor: string; error?: string } {
  const t = texto.trim();
  if (!t) return { valor: "" };
  const n = normalizar(t);
  if (c.tipo === "opcion") {
    // También vale una parte de la etiqueta: "Arrendado (alquilado)" acepta "arrendado" o "alquilado"
    const o = c.opciones?.find((x) => normalizar(x.valor) === n || normalizar(x.etiqueta) === n || x.etiqueta.split(/[/()]/).map(normalizar).includes(n));
    return o ? { valor: o.valor } : { valor: "", error: `“${t}” no es una opción válida (${c.opciones?.map((x) => x.etiqueta).join(", ")})` };
  }
  if (c.tipo === "relacion") {
    const lista = relaciones[c.nombre] ?? [];
    const exacta = lista.filter((o) => normalizar(o.etiqueta) === n);
    const parcial = exacta.length ? exacta : lista.filter((o) => o.etiqueta.split(" · ").some((p) => normalizar(p) === n));
    if (parcial.length === 1) return { valor: parcial[0].valor };
    return { valor: "", error: parcial.length > 1 ? `“${t}” coincide con varios registros: escribilo completo` : `No se encontró “${t}” en ${c.etiqueta}` };
  }
  if (c.tipo === "fecha") {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
    if (m) {
      const anio = m[3].length === 2 ? `20${m[3]}` : m[3];
      return { valor: `${anio}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` };
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) return { valor: t.slice(0, 10) };
    if (/^\d{5}$/.test(t)) return { valor: fechaIso(new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000)) }; // número de serie de Excel
    return { valor: "", error: `Fecha inválida “${t}” (usá dd/mm/aaaa)` };
  }
  if (c.tipo === "booleano") return { valor: ["si", "s", "true", "1", "x", "verdadero"].includes(n) ? "true" : "false" };
  return { valor: t };
}

/** Vista previa: asocia columnas con campos y valida cada fila (formato, opciones y relaciones). */
export async function prepararImportacion(def: EntidadDef, matriz: string[][], numeros?: number[]): Promise<Previa> {
  const campos = camposImportables(def);
  const filasUtiles = matriz.filter((f) => f.some((c) => c.trim() !== ""));
  if (!filasUtiles.length) throw new Error("El archivo está vacío");
  const [encabezado, ...resto] = filasUtiles;
  const datos = resto.filter((f) => !f.some((c) => c.includes("borrar esta fila")));
  const filaEnArchivo = new Map(matriz.map((f, i) => [f, i + 1])); // número real aunque haya filas vacías o de ayuda
  if (datos.length > MAX_FILAS) throw new Error(`El archivo tiene ${datos.length} filas: el máximo por importación es ${MAX_FILAS}`);
  const columnas = encabezado.map((titulo) => {
    const n = normalizar(titulo.replace(/\*/g, ""));
    const c = campos.find((x) => normalizar(x.etiqueta) === n || normalizar(x.nombre) === n);
    return { titulo: titulo.trim(), campo: c?.nombre ?? null };
  });
  const faltantes = campos.filter((c) => c.requerido && !columnas.some((x) => x.campo === c.nombre) && !(def.slug === "campanias" && c.nombre === "nombre")).map((c) => c.etiqueta);
  const relaciones = await opcionesRelaciones(def);
  const regs = await registrosExistentes(def);
  const filas = datos.map((f, i) => {
    const valores: Valores = {};
    const errores: Record<string, string> = {};
    const crudos: Record<string, string> = {};
    columnas.forEach((col, j) => {
      if (!col.campo) return;
      const c = campos.find((x) => x.nombre === col.campo)!;
      crudos[c.nombre] = f[j] ?? "";
      const r = convertir(c, f[j] ?? "", relaciones);
      valores[c.nombre] = r.valor;
      if (r.error) errores[c.nombre] = r.error;
    });
    const n = numeros?.[i] ?? filaEnArchivo.get(f) ?? i + 2;
    const reg = buscarExistente(def, valores, regs);
    if (reg) {
      // Ya cargado: solo cuenta lo que estaba vacío en la base (los datos viejos del resto no se tocan ni se revalidan)
      const vacio = (c: CampoDef) => reg[c.nombre] === null || reg[c.nombre] === undefined || reg[c.nombre] === "";
      const comp = completarExistente(def, reg, valores);
      const v = validarEntidad(def, comp.valores, "edicion");
      const errs: Record<string, string> = {};
      for (const c of campos) if (vacio(c) && c.tipo !== "booleano" && (crudos[c.nombre] ?? "").trim()) { const e = errores[c.nombre] ?? v.errores[c.nombre]; if (e) errs[c.nombre] = e; }
      const distintos = campos.filter((c) => !vacio(c) && c.tipo !== "booleano" && (crudos[c.nombre] ?? "").trim() && !mismoTexto(c, crudos[c.nombre], textoImportable(c, reg))).map((c) => c.etiqueta);
      return { n, valores, errores: errs, existente: { completa: comp.completa, distintos } };
    }
    const v = validarEntidad(def, valores, "alta");
    for (const [k, e] of Object.entries(v.errores)) if (!errores[k]) errores[k] = e;
    return { n, valores, errores };
  });
  marcarRepetidos(filas, [def.etiqueta[0], ...campos.filter((c) => c.tipo === "patente" || c.tipo === "cuit").map((c) => c.nombre)]);
  return { columnas, faltantes, filas };
}

// ───────── Registros ya cargados: se reconocen y solo se completan sus datos vacíos ─────────

const clave = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const NUMERICOS = ["decimal", "dinero", "porcentaje", "entero"];

async function registrosExistentes(def: EntidadDef): Promise<Record<string, unknown>[]> {
  return delegate(prisma, def.modelo).findMany({ where: { ...(def.filtroBase ?? {}) }, include: includeRelaciones(def), take: 20000 });
}

/** El registro ya cargado que corresponde a la fila: por patente / CUIT / CUIL, o por los campos de su nombre. */
export function buscarExistente(def: EntidadDef, valores: Valores, regs: Record<string, unknown>[]): Record<string, unknown> | null {
  for (const c of def.campos.filter((x) => x.tipo === "patente" || x.tipo === "cuit")) {
    const k = clave(valores[c.nombre]);
    if (k) { const r = regs.find((x) => clave(x[c.nombre]) === k); if (r) return r; }
  }
  const nombre = def.etiqueta.filter((e) => !e.includes(".") && def.campos.some((c) => c.nombre === e));
  if (!nombre.length || nombre.some((e) => !clave(valores[e]))) return null;
  return regs.find((x) => nombre.every((e) => clave(x[e]) === clave(valores[e]))) ?? null;
}

/** Valores del registro existente con lo vacío completado desde el archivo (lo cargado nunca se pisa). */
export function completarExistente(def: EntidadDef, reg: Record<string, unknown>, valores: Valores) {
  const base: Valores = valoresIniciales(def, reg);
  const completa: string[] = [], nombres: string[] = [];
  for (const c of camposImportables(def)) {
    const v = valores[c.nombre];
    if (v === undefined || v === "" || c.tipo === "booleano") continue;
    const actual = reg[c.nombre];
    if (actual === null || actual === undefined || actual === "") { base[c.nombre] = v; completa.push(c.etiqueta); nombres.push(c.nombre); }
  }
  return { valores: base, completa, nombres };
}

/** Valor de un registro tal como lo escribe/espera la planilla (opciones y relaciones por su nombre, fechas dd/mm/aaaa). */
export function textoImportable(c: CampoDef, reg: Record<string, unknown>): string | number {
  const v = reg[c.nombre];
  if (v === null || v === undefined || v === "") return "";
  if (c.tipo === "opcion") return c.opciones?.find((o) => o.valor === v)?.etiqueta ?? String(v);
  if (c.tipo === "relacion" && c.relacion) { const rel = reg[c.relacion.include] as Record<string, unknown> | undefined; return rel ? etiquetaDe(c.relacion.etiqueta, rel) : ""; }
  if (c.tipo === "fecha") return fecha(v);
  if (c.tipo === "booleano") return v ? "Sí" : "No";
  if (c.tipo === "cuit") return formatearCuit(String(v));
  if (NUMERICOS.includes(c.tipo)) return Number(String(v));
  return String(v);
}

function mismoTexto(c: CampoDef, archivo: string, cargado: string | number): boolean {
  if (clave(archivo) === clave(cargado)) return true;
  if (NUMERICOS.includes(c.tipo)) {
    const a = archivo.trim(), n = /,/.test(a) ? Number(a.replace(/\./g, "").replace(",", ".")) : Number(a);
    return n === Number(cargado);
  }
  if (c.tipo === "fecha") return convertir(c, archivo, {}).valor === convertir(c, String(cargado), {}).valor;
  if (c.tipo === "opcion") return clave(convertir(c, archivo, {}).valor || archivo) === clave(c.opciones?.find((o) => o.etiqueta === cargado)?.valor ?? cargado);
  return clave(archivo) === clave(cargado);
}

/** Repetidos dentro del mismo archivo (ej. nombre, razón social, interno, patente, CUIT). */
function marcarRepetidos(filas: FilaImportacion[], claves: string[]) {
  for (const clave of [...new Set(claves)]) {
    const vistos = new Map<string, number>();
    for (const f of filas) {
      const k = normalizar(String(f.valores[clave] ?? ""));
      if (!k) continue;
      if (vistos.has(k) && !f.errores[clave]) f.errores[clave] = `Repetido en la fila ${vistos.get(k)} del archivo`;
      else if (!vistos.has(k)) vistos.set(k, f.n);
    }
  }
}

// ───────── Tractores y acoplados en un solo archivo ─────────

export const TIPO_VEHICULO = "__vehiculo";
const COLUMNA_VEHICULO = "Tipo de vehículo";

/** Reconoce el tipo de vehículo de una fila: tractor/camión → camiones; acoplado/semirremolque/batea/tolva → acoplados. */
export function slugVehiculo(texto: string): "camiones" | "acoplados" | null {
  const n = normalizar(texto);
  if (!n) return null;
  if (/^(tractor|camion|chasis|c)\b/.test(n)) return "camiones";
  if (/^(acoplado|semi|semirremolque|batea|tolva|carreton|a)\b/.test(n)) return "acoplados";
  return null;
}

/** Campos del archivo combinado: la columna del tipo de vehículo + los de tractores y acoplados (sin repetir). */
export function camposVehiculos(defCam: EntidadDef, defAco: EntidadDef) {
  const vistos = new Set<string>();
  const campos = [...camposImportables(defCam), ...camposImportables(defAco)].filter((c) => (vistos.has(c.nombre) ? false : (vistos.add(c.nombre), true)));
  return [{ nombre: TIPO_VEHICULO, etiqueta: COLUMNA_VEHICULO, requerido: true }, ...campos.map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, requerido: !!c.requerido && !!defAco.campos.find((x) => x.nombre === c.nombre)?.requerido }))];
}

export function plantillaVehiculos(defCam: EntidadDef, defAco: EntidadDef): string {
  const campos = camposVehiculos(defCam, defAco);
  const celda = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const encabezado = campos.map((c) => celda(`${c.etiqueta}${c.requerido ? " *" : ""}`)).join(";");
  const ayuda = campos.map((c) => celda(c.nombre === TIPO_VEHICULO ? "(Tractor o Acoplado) — borrar esta fila" : c.nombre === "kilometros" || c.nombre === "choferHabitualId" ? "(solo tractores)" : "")).join(";");
  return "\uFEFF" + [encabezado, ayuda].join("\r\n") + "\r\n";
}

/** Vista previa del archivo combinado: cada fila se valida como tractor o como acoplado según su tipo. */
export async function prepararImportacionVehiculos(defCam: EntidadDef, defAco: EntidadDef, matriz: string[][]): Promise<Previa> {
  const filasUtiles = matriz.filter((f) => f.some((c) => c.trim() !== ""));
  if (!filasUtiles.length) throw new Error("El archivo está vacío");
  const [encabezado, ...resto] = filasUtiles;
  const iTipo = encabezado.findIndex((t) => ["tipo de vehiculo", "vehiculo", "categoria", "tipo vehiculo"].includes(normalizar(t.replace(/\*/g, ""))));
  if (iTipo < 0) throw new Error(`Falta la columna “${COLUMNA_VEHICULO}” (Tractor o Acoplado)`);
  // Números de fila reales del archivo (las filas vacías o de ayuda no cuentan como datos)
  const datos = resto.map((f) => ({ f, n: matriz.indexOf(f) + 1 })).filter(({ f }) => !f.some((c) => c.includes("borrar esta fila")));
  if (datos.length > MAX_FILAS) throw new Error(`El archivo tiene ${datos.length} filas: el máximo por importación es ${MAX_FILAS}`);
  const grupos: Record<"camiones" | "acoplados", typeof datos> = { camiones: [], acoplados: [] };
  const sinTipo: FilaImportacion[] = [];
  for (const d of datos) {
    const slug = slugVehiculo(d.f[iTipo] ?? "");
    if (slug) grupos[slug].push(d);
    else sinTipo.push({ n: d.n, valores: { [TIPO_VEHICULO]: d.f[iTipo] ?? "" }, errores: { [TIPO_VEHICULO]: `“${d.f[iTipo] ?? ""}” no es Tractor ni Acoplado` } });
  }
  const filas: FilaImportacion[] = [...sinTipo];
  const columnas = new Map<string, string | null>();
  const faltantes = new Set<string>();
  for (const [slug, def] of [["camiones", defCam], ["acoplados", defAco]] as const) {
    if (!grupos[slug].length) continue;
    const p = await prepararImportacion(def, [encabezado, ...grupos[slug].map((d) => d.f)], grupos[slug].map((d) => d.n));
    p.columnas.forEach((c) => { if (c.campo || !columnas.has(c.titulo)) columnas.set(c.titulo, c.campo); });
    p.faltantes.forEach((x) => faltantes.add(x));
    for (const f of p.filas) filas.push({ ...f, valores: { ...f.valores, [TIPO_VEHICULO]: slug === "camiones" ? "Tractor" : "Acoplado" } });
  }
  filas.sort((a, b) => a.n - b.n);
  // Patente e interno no se pueden repetir entre tractores y acoplados
  marcarRepetidos(filas, ["patente", "interno"]);
  const cols = encabezado.map((t, i) => ({ titulo: t.trim(), campo: i === iTipo ? TIPO_VEHICULO : columnas.get(t.trim()) ?? null }));
  return { columnas: cols, faltantes: [...faltantes], filas };
}

/** Confirma el archivo combinado: cada fila se crea como tractor o acoplado (revalidada, con permiso de cada uno). */
export async function confirmarImportacionVehiculos(defs: { camiones?: EntidadDef; acoplados?: EntidadDef }, filas: { n: number; valores: Valores }[], usuarioId: number, puedeEditar: { camiones?: boolean; acoplados?: boolean } = { camiones: true, acoplados: true }): Promise<ResultadoImportacion> {
  if (filas.length > MAX_FILAS) throw new Error(`Máximo ${MAX_FILAS} filas por importación`);
  const res: ResultadoImportacion = { creados: 0, completados: 0, sinCambios: 0, errores: [] };
  for (const f of filas) {
    const slug = slugVehiculo(String(f.valores?.[TIPO_VEHICULO] ?? ""));
    const def = slug ? defs[slug] : undefined;
    if (!def) {
      res.errores.push({ n: f.n, mensaje: slug ? `No tenés permiso para crear ${slug === "camiones" ? "tractores" : "acoplados"}` : "Tipo de vehículo inválido" });
      continue;
    }
    const r = await confirmarImportacion(def, [f], usuarioId, !!puedeEditar[slug!]);
    res.creados += r.creados;
    res.completados += r.completados;
    res.sinCambios += r.sinCambios;
    res.errores.push(...r.errores);
  }
  return res;
}

export interface ResultadoImportacion {
  creados: number;
  completados: number; // ya existían: se completaron datos vacíos
  sinCambios: number; // ya existían y el archivo no agrega nada
  errores: { n: number; mensaje: string }[];
}

/** Confirma: vuelve a validar cada fila en el servidor y la crea con el servicio normal (auditado). */
export async function confirmarImportacion(def: EntidadDef, filas: { n: number; valores: Valores }[], usuarioId: number, puedeEditar = true): Promise<ResultadoImportacion> {
  if (def.sinAlta) throw new Error(`${def.titulo}: se generan solas, no se importan`); // FB-201
  if (filas.length > MAX_FILAS) throw new Error(`Máximo ${MAX_FILAS} filas por importación`);
  const permitidos = new Set(camposImportables(def).map((c) => c.nombre));
  const res: ResultadoImportacion = { creados: 0, completados: 0, sinCambios: 0, errores: [] };
  const regs = await registrosExistentes(def); // se vuelve a buscar en la base: nunca se confía en la vista previa
  for (const f of filas) {
    const valores: Valores = {};
    for (const [k, v] of Object.entries(f.valores ?? {})) if (permitidos.has(k)) valores[k] = typeof v === "string" ? v : "";
    const reg = buscarExistente(def, valores, regs);
    const comp = reg ? completarExistente(def, reg, valores) : null;
    if (reg && comp) {
      if (!comp.nombres.length) { res.sinCambios++; continue; }
      if (!puedeEditar) { res.errores.push({ n: f.n, mensaje: "Ya está cargado y no tenés permiso para completarlo" }); continue; }
    }
    const r = reg && comp ? await completarVacios(def, reg.id as number, comp.valores, comp.nombres, usuarioId) : await crear(def, valores, usuarioId);
    if (r.ok) {
      const hecho = (r as { completados?: string[] }).completados;
      if (reg) { if (hecho && !hecho.length) res.sinCambios++; else res.completados++; } else res.creados++;
      const nuevo = await delegate(prisma, def.modelo).findFirst({ where: { id: r.id }, include: includeRelaciones(def) });
      if (nuevo) { const i = regs.findIndex((x) => x.id === r.id); if (i >= 0) regs[i] = nuevo; else regs.push(nuevo); }
    } else res.errores.push({ n: f.n, mensaje: Object.entries(r.errores).map(([k, e]) => (k === "_" ? e : `${def.campos.find((c) => c.nombre === k)?.etiqueta ?? k}: ${e}`)).filter((x, i, a) => a.indexOf(x) === i).join(" · ") });
  }
  return res;
}
