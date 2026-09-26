// Convierte los valores de un formulario (strings) en datos tipados, y los
// valida según la definición de campos. Se usa igual en el navegador (para
// feedback inmediato) y en el servidor (única validación que cuenta).
import type { CampoDef, EntidadDef } from "./tipos";
import { parsearEscalas } from "../agro/calculos";
import { campaniaValida, cuitValido, normalizarCuit, normalizarPatente, parsearNumero, patenteValida } from "../validaciones";

export type Errores = Record<string, string>;
export type Valores = Record<string, string | undefined>;
export type Datos = Record<string, string | number | boolean | Date | null>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function convertir(campo: CampoDef, crudo: string | undefined): { valor: Datos[string]; error?: string } {
  const txt = (crudo ?? "").trim();
  if (campo.tipo === "booleano") return { valor: txt === "on" || txt === "true" || txt === "1" };
  if (txt === "") return campo.requerido ? { valor: null, error: "Campo obligatorio" } : { valor: null };

  const largo = campo.maxLargo ?? (campo.tipo === "textoLargo" ? 2000 : 200);
  switch (campo.tipo) {
    case "texto":
    case "textoLargo":
    case "telefono":
      return txt.length > largo ? { valor: txt, error: `Máximo ${largo} caracteres` } : { valor: txt };
    case "email":
      return EMAIL_RE.test(txt) ? { valor: txt.toLowerCase() } : { valor: txt, error: "Email inválido" };
    case "cuit":
      return cuitValido(txt) ? { valor: normalizarCuit(txt) } : { valor: txt, error: "CUIT/CUIL inválido (verificá los 11 dígitos)" };
    case "patente":
      return patenteValida(txt) ? { valor: normalizarPatente(txt) } : { valor: txt, error: "Patente inválida" };
    case "opcion":
      return campo.opciones?.some((o) => o.valor === txt) ? { valor: txt } : { valor: txt, error: "Opción inválida" };
    case "relacion":
    case "entero": {
      const n = parsearNumero(txt);
      if (n === null || n === "NaN" || !/^-?\d+$/.test(n)) return { valor: txt, error: "Debe ser un número entero" };
      return rango(campo, Number(n));
    }
    case "decimal":
    case "dinero":
    case "porcentaje": {
      const n = parsearNumero(txt);
      if (n === null || n === "NaN") return { valor: txt, error: "Número inválido" };
      const r = rango(campo, Number(n));
      return r.error ? r : { valor: n }; // se guarda como string decimal exacto
    }
    case "escalas": {
      const r = parsearEscalas(txt);
      return r.error ? { valor: txt, error: r.error } : { valor: r.escalas.map((e) => `${e.desde}-${e.hasta ?? ""}: ${e.porcentaje}`).join("\n") };
    }
    case "fecha": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(txt)) return { valor: txt, error: "Fecha inválida" };
      const d = new Date(`${txt}T00:00:00.000Z`);
      return Number.isNaN(d.getTime()) ? { valor: txt, error: "Fecha inválida" } : { valor: d };
    }
  }
}

function rango(campo: CampoDef, n: number): { valor: number; error?: string } {
  if (campo.min !== undefined && n < campo.min) return { valor: n, error: `Mínimo ${campo.min}` };
  if (campo.max !== undefined && n > campo.max) return { valor: n, error: `Máximo ${campo.max}` };
  return { valor: n };
}

/** Reglas de negocio propias de cada entidad (además de las de tipo de campo). */
function reglasEntidad(slug: string, d: Datos, e: Errores) {
  const num = (k: string) => (d[k] === null || d[k] === undefined ? null : Number(d[k]));
  if (slug === "campos") {
    const tot = num("superficieTotal");
    const prod = num("superficieProductiva");
    if (tot !== null && prod !== null && prod > tot) e.superficieProductiva = "No puede superar la superficie total";
    if (d.tenencia === "ALQUILADO" && !d.vencimientoContrato) e.vencimientoContrato = "Obligatorio para campos alquilados";
    if (d.inicioContrato instanceof Date && d.vencimientoContrato instanceof Date && d.vencimientoContrato < d.inicioContrato)
      e.vencimientoContrato = "Debe ser posterior al inicio";
  }
  if (slug === "lotes") {
    const s = num("superficie");
    const p = num("superficieProductiva");
    if (s !== null && p !== null && p > s) e.superficieProductiva = "No puede superar la superficie del lote";
  }
  if (slug === "campanias") {
    if (typeof d.ciclo === "string" && !campaniaValida(d.ciclo)) e.ciclo = "Formato AAAA/AAAA con años consecutivos (ej. 2026/2027)";
    if (d.fechaInicio instanceof Date && d.fechaFin instanceof Date && d.fechaFin < d.fechaInicio) e.fechaFin = "Debe ser posterior al inicio";
  }
  if (slug === "tarifas") {
    if (d.vigenciaDesde instanceof Date && d.vigenciaHasta instanceof Date && d.vigenciaHasta < d.vigenciaDesde) e.vigenciaHasta = "Debe ser posterior al inicio de vigencia";
    if (d.origenId && d.origenId === d.destinoId) e.destinoId = "El destino debe ser distinto del origen";
  }
  if (slug === "reglas-comision-agricola" && d.vigenciaDesde instanceof Date && d.vigenciaHasta instanceof Date && d.vigenciaHasta < d.vigenciaDesde)
    e.vigenciaHasta = "Debe ser posterior al inicio de vigencia";
  if (slug === "reglas-comision-chofer") {
    if (d.vigenciaDesde instanceof Date && d.vigenciaHasta instanceof Date && d.vigenciaHasta < d.vigenciaDesde) e.vigenciaHasta = "Debe ser posterior al inicio";
    if (d.kmDesde !== null && d.kmHasta !== null && d.kmDesde !== undefined && d.kmHasta !== undefined && Number(d.kmHasta) <= Number(d.kmDesde)) e.kmHasta = "Debe ser mayor a la distancia desde";
    if (d.base === "FACTURACION" && d.valor !== null && Number(d.valor) > 100) e.valor = "Un porcentaje no puede superar 100";
  }
  if (slug === "documentos") {
    if (d.emision instanceof Date && d.vencimiento instanceof Date && d.vencimiento < d.emision) e.vencimiento = "Debe ser posterior a la emisión";
  }
  if (slug === "parametros" && typeof d.clave === "string" && !/^[A-Z0-9_]+$/.test(d.clave)) e.clave = "Solo mayúsculas, números y guion bajo";
  if (slug === "choferes") {
    if (typeof d.dni === "string" && !/^\d{7,8}$/.test(d.dni.replace(/\./g, ""))) e.dni = "DNI inválido (7 u 8 dígitos)";
    else if (typeof d.dni === "string") d.dni = d.dni.replace(/\./g, "");
    if (typeof d.modalidadLiquidacion === "string" && d.modalidadLiquidacion.startsWith("SUELDO_FIJO") && !(Number(d.sueldoFijo) > 0))
      e.sueldoFijo = "Indicá el sueldo fijo mensual";
  }
}

export function validarEntidad(def: EntidadDef, valores: Valores, modo: "alta" | "edicion"): { datos: Datos; errores: Errores } {
  const datos: Datos = {};
  const errores: Errores = {};
  for (const campo of def.campos) {
    if (modo === "edicion" && campo.soloAlta) continue;
    const { valor, error } = convertir(campo, valores[campo.nombre]);
    datos[campo.nombre] = valor;
    if (error) errores[campo.nombre] = error;
  }
  reglasEntidad(def.slug, datos, errores);
  return { datos, errores };
}
