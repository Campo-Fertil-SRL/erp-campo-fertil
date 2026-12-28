// FB-350: constantes de sueldos que se usan también en el navegador (sin base de datos).

export const AREAS_SUELDO: Record<string, string> = { CAMPO: "Campo", PLANTA: "Planta / acopio", TRANSPORTE: "Transporte", TALLER: "Taller", ADMINISTRACION: "Administración", OTRO: "Otro" };

/** Gremios (convenios) de los resúmenes del contador. */
export const GREMIOS: Record<string, string> = { ETA: "ETA (trabajadores agrarios)", COM: "Comercio", TRA: "Camioneros (choferes)", ACOP: "Acopio", EXC: "Fuera de convenio" };
export const nombreGremio = (g: string | null | undefined) => (g ? GREMIOS[g] ?? g : "Sin gremio");

/** Área propuesta según el gremio (se puede cambiar en la ficha del empleado). */
export function areaPorGremio(gremio: string | null | undefined) {
  switch ((gremio ?? "").toUpperCase()) {
    case "ETA": return "CAMPO";
    case "ACOP": return "PLANTA";
    case "TRA": return "TRANSPORTE";
    default: return "ADMINISTRACION";
  }
}
/**
 * Gremio según la categoría del recibo (los PDF no traen el gremio): PEGR, COND, ENC, PUEST, ESP → ETA;
 * VEN, MAE, ADM → Comercio; CHOFE → Camioneros; AUX, RECIB, BALAC → Acopio; S/C → Fuera de convenio.
 */
export function gremioPorCategoria(cat: string | null | undefined): string | null {
  const c = (cat ?? "").trim().toUpperCase();
  if (!c) return null;
  if (/^(PEGR|COND|ENC|PUEST|ESP|PEON|TRACT)/.test(c)) return "ETA";
  if (/^(VEN|MAE|ADM|CAJ)/.test(c)) return "COM";
  if (/^CHOF/.test(c)) return "TRA";
  if (/^(AUX|RECIB|BALAC)/.test(c)) return "ACOP";
  if (/^S\/C/.test(c)) return "EXC";
  return null;
}
/** Los choferes (gremio TRA): figuran para el banco y sus cargas sociales van a los camiones; no se pagan acá. */
export const esGremioChofer = (gremio: string | null | undefined) => (gremio ?? "").toUpperCase() === "TRA";

const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
/** "2026-11" → "NOV26" */
export const etiquetaPeriodo = (p: string) => { const [a, m] = p.split("-"); return `${MESES[Number(m) - 1] ?? m}${a.slice(2)}`; };
/** "2026-11" → "noviembre 2026" */
/** FB-456: tipos de liquidación de un mes: el recibo mensual y el SAC (aguinaldo) liquidado aparte. */
/** FB-485: FINAL: la liquidación final (baja) de uno o más empleados, aparte del mes («NOV26 Final»). */
export const TIPOS_LIQUIDACION: Record<string, string> = { MENSUAL: "Mensual", SAC: "SAC (aguinaldo)", FINAL: "Liquidación final" };
export type TipoLiquidacion = "MENSUAL" | "SAC" | "FINAL";
export const tipoLiquidacionValido = (t: unknown): t is TipoLiquidacion => t === "MENSUAL" || t === "SAC" || t === "FINAL";
/** FB-485: motivos de la baja (liquidación final). */
export const MOTIVOS_BAJA = ["Renuncia", "Despido", "Fin de contrato", "Acuerdo", "Jubilación", "Fallecimiento", "Otro"] as const;
/** «DIC26» o «DIC26 SAC». */
export const etiquetaLiquidacion = (p: { periodo: string; tipo?: string | null }) => `${etiquetaPeriodo(p.periodo)}${p.tipo === "SAC" ? " SAC" : p.tipo === "FINAL" ? " Final" : ""}`;
/** El nombre del archivo dice SAC o aguinaldo. */
/** FB-485: el nombre del archivo dice «final» (liquidación final). */
export const pareceFinal = (archivo: string) => /(^|[^a-z])(final|finales)([^a-z]|$)/i.test(archivo);
export const pareceSac = (archivo: string) => /(^|[^a-z])(sac|aguinaldo)([^a-z]|$)|s\.a\.c/i.test(archivo);
export const periodoLargo = (p: string) => { const [a, m] = p.split("-"); return `${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][Number(m) - 1] ?? m} ${a}`; };
export const periodoValido = (p: string | null | undefined): p is string => !!p && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
/** Mes anterior: "2026-01" → "2025-12" */
export function periodoAnterior(p: string) {
  const [a, m] = p.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}
