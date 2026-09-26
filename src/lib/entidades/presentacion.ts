import type { CampoDef, EntidadDef } from "./tipos";
import { etiquetaDe } from "./servicio";
import { fecha, fechaInput, num, pesos, diasHasta } from "../formato";
import { formatearCuit } from "../validaciones";

export interface Celda {
  texto: string;
  color?: string; // insignia
}

const CAMPOS_VENCIMIENTO = new Set(["licenciaVencimiento", "vencimientoContrato"]);

export function alertaVencimiento(v: unknown): { color: string; texto: string } | null {
  const d = diasHasta(v as Date);
  if (d === null) return null;
  if (d < 0) return { color: "red", texto: "Vencido" };
  if (d <= 7) return { color: "red", texto: `Vence en ${d} d` };
  if (d <= 15) return { color: "orange", texto: `Vence en ${d} d` };
  if (d <= 30) return { color: "amber", texto: `Vence en ${d} d` };
  return null;
}

export function formatearCelda(campo: CampoDef | undefined, fila: Record<string, unknown>, nombre: string): Celda {
  const v = fila[nombre];
  if (!campo) return { texto: v == null ? "—" : String(v) };
  if (campo.relacion) {
    const rel = fila[campo.relacion.include] as Record<string, unknown> | null;
    if (!rel) return { texto: "—" };
    return { texto: etiquetaDe(campo.relacion.etiqueta, rel), color: typeof rel.color === "string" ? rel.color : undefined };
  }
  if (v === null || v === undefined || v === "") return { texto: "—" };
  switch (campo.tipo) {
    case "opcion":
      return { texto: campo.opciones?.find((o) => o.valor === v)?.etiqueta ?? String(v) };
    case "fecha": {
      const a = CAMPOS_VENCIMIENTO.has(nombre) ? alertaVencimiento(v) : null;
      return a ? { texto: `${fecha(v)} · ${a.texto}`, color: a.color } : { texto: fecha(v) };
    }
    case "decimal":
    case "entero":
      return { texto: campo.max !== undefined && campo.max <= 2100 && campo.min !== undefined && campo.min >= 1900 ? String(v) : num(v) }; // años sin separador de miles
    case "dinero":
      return { texto: pesos(v) };
    case "porcentaje":
      return { texto: `${num(v)} %` };
    case "booleano":
      return { texto: v ? "Sí" : "No" };
    case "cuit":
      return { texto: formatearCuit(String(v)) };
    default:
      return { texto: String(v) };
  }
}

/** Convierte un registro de la base a strings para precargar el formulario. */
export function valoresIniciales(def: EntidadDef, reg: Record<string, unknown> | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of def.campos) {
    const v = reg?.[c.nombre];
    if (v === null || v === undefined) out[c.nombre] = c.tipo === "booleano" ? "false" : "";
    else if (c.tipo === "fecha") out[c.nombre] = fechaInput(v);
    else if (c.tipo === "cuit") out[c.nombre] = formatearCuit(String(v));
    else out[c.nombre] = String(v);
  }
  return out;
}

/** Texto plano para exportar a CSV. */
export function valorExportable(campo: CampoDef | undefined, fila: Record<string, unknown>, nombre: string): string {
  const c = formatearCelda(campo, fila, nombre);
  if (campo && ["decimal", "dinero", "porcentaje", "entero"].includes(campo.tipo)) {
    const v = fila[nombre];
    return v == null ? "" : String(v).replace(".", ",");
  }
  if (campo?.tipo === "fecha") return fila[nombre] ? fecha(fila[nombre]) : "";
  return c.texto === "—" ? "" : c.texto;
}
