// Importación de maestros desde Excel (.xlsx) o CSV: plantilla, lectura, vista previa con errores por fila
// y confirmación. La confirmación vuelve a validar TODO en el servidor (nunca confía en la vista previa)
// y crea cada registro con el mismo servicio (y la misma auditoría) que el alta manual.
import { readSheet } from "read-excel-file/node";
import type { CampoDef, EntidadDef } from "./entidades/tipos";
import { crear, opcionesRelaciones } from "./entidades/servicio";
import { validarEntidad, type Valores } from "./entidades/validacion";

export const MAX_FILAS = 2000;

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Campos que se pueden importar (los calculados por el sistema se omiten). */
export function camposImportables(def: EntidadDef): CampoDef[] {
  return def.campos.filter((c) => !(c.soloAlta && c.ayuda?.toLowerCase().includes("calcula")));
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

/** Lee el archivo subido (xlsx o csv) como matriz de textos. */
export async function leerArchivo(nombre: string, datos: Buffer): Promise<string[][]> {
  if (/\.xlsx$/i.test(nombre)) {
    const hoja = await readSheet(datos);
    return hoja.map((fila) => fila.map((v) => (v === null || v === undefined ? "" : v instanceof Date ? fechaIso(v) : String(v))));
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
    const o = c.opciones?.find((x) => normalizar(x.valor) === n || normalizar(x.etiqueta) === n);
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
export async function prepararImportacion(def: EntidadDef, matriz: string[][]): Promise<Previa> {
  const campos = camposImportables(def);
  const filasUtiles = matriz.filter((f) => f.some((c) => c.trim() !== ""));
  if (!filasUtiles.length) throw new Error("El archivo está vacío");
  const [encabezado, ...resto] = filasUtiles;
  const datos = resto.filter((f) => !f.some((c) => c.includes("borrar esta fila")));
  if (datos.length > MAX_FILAS) throw new Error(`El archivo tiene ${datos.length} filas: el máximo por importación es ${MAX_FILAS}`);
  const columnas = encabezado.map((titulo) => {
    const n = normalizar(titulo.replace(/\*/g, ""));
    const c = campos.find((x) => normalizar(x.etiqueta) === n || normalizar(x.nombre) === n);
    return { titulo: titulo.trim(), campo: c?.nombre ?? null };
  });
  const faltantes = campos.filter((c) => c.requerido && !columnas.some((x) => x.campo === c.nombre) && !(def.slug === "campanias" && c.nombre === "nombre")).map((c) => c.etiqueta);
  const relaciones = await opcionesRelaciones(def);
  const filas = datos.map((f, i) => {
    const valores: Valores = {};
    const errores: Record<string, string> = {};
    columnas.forEach((col, j) => {
      if (!col.campo) return;
      const c = campos.find((x) => x.nombre === col.campo)!;
      const r = convertir(c, f[j] ?? "", relaciones);
      valores[c.nombre] = r.valor;
      if (r.error) errores[c.nombre] = r.error;
    });
    const v = validarEntidad(def, valores, "alta");
    for (const [k, e] of Object.entries(v.errores)) if (!errores[k]) errores[k] = e;
    return { n: i + 2, valores, errores };
  });
  // Repetidos dentro del mismo archivo (primer campo de la etiqueta, ej. nombre, razón social, interno)
  const clave = def.etiqueta[0];
  const vistos = new Map<string, number>();
  for (const f of filas) {
    const k = normalizar(String(f.valores[clave] ?? ""));
    if (!k) continue;
    if (vistos.has(k) && !f.errores[clave]) f.errores[clave] = `Repetido en la fila ${vistos.get(k)} del archivo`;
    else vistos.set(k, f.n);
  }
  return { columnas, faltantes, filas };
}

export interface ResultadoImportacion {
  creados: number;
  errores: { n: number; mensaje: string }[];
}

/** Confirma: vuelve a validar cada fila en el servidor y la crea con el servicio normal (auditado). */
export async function confirmarImportacion(def: EntidadDef, filas: { n: number; valores: Valores }[], usuarioId: number): Promise<ResultadoImportacion> {
  if (filas.length > MAX_FILAS) throw new Error(`Máximo ${MAX_FILAS} filas por importación`);
  const permitidos = new Set(camposImportables(def).map((c) => c.nombre));
  const res: ResultadoImportacion = { creados: 0, errores: [] };
  for (const f of filas) {
    const valores: Valores = {};
    for (const [k, v] of Object.entries(f.valores ?? {})) if (permitidos.has(k)) valores[k] = typeof v === "string" ? v : "";
    const r = await crear(def, valores, usuarioId);
    if (r.ok) res.creados++;
    else res.errores.push({ n: f.n, mensaje: Object.entries(r.errores).map(([k, e]) => (k === "_" ? e : `${def.campos.find((c) => c.nombre === k)?.etiqueta ?? k}: ${e}`)).filter((x, i, a) => a.indexOf(x) === i).join(" · ") });
  }
  return res;
}
