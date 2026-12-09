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
/** Los choferes (gremio TRA) están solo para el archivo del banco. */
export const esGremioChofer = (gremio: string | null | undefined) => (gremio ?? "").toUpperCase() === "TRA";

const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
/** "2026-11" → "NOV26" */
export const etiquetaPeriodo = (p: string) => { const [a, m] = p.split("-"); return `${MESES[Number(m) - 1] ?? m}${a.slice(2)}`; };
/** "2026-11" → "noviembre 2026" */
export const periodoLargo = (p: string) => { const [a, m] = p.split("-"); return `${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][Number(m) - 1] ?? m} ${a}`; };
export const periodoValido = (p: string | null | undefined): p is string => !!p && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
/** Mes anterior: "2026-01" → "2025-12" */
export function periodoAnterior(p: string) {
  const [a, m] = p.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}
