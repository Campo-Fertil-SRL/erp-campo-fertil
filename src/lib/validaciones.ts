/** Normaliza un CUIT/CUIL a 11 dígitos (acepta guiones y espacios). */
export function normalizarCuit(v: string): string {
  return v.replace(/[^0-9]/g, "");
}

/** Valida CUIT/CUIL argentino con dígito verificador (módulo 11). */
export function cuitValido(valor: string): boolean {
  const c = normalizarCuit(valor);
  if (!/^\d{11}$/.test(c)) return false;
  if (!["20", "23", "24", "25", "26", "27", "30", "33", "34"].includes(c.slice(0, 2))) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(c[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) return false;
  return dv === Number(c[10]);
}

export function formatearCuit(valor: string): string {
  const c = normalizarCuit(valor);
  return c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : valor;
}

/**
 * Convierte un número escrito por el usuario a string decimal estándar.
 * Acepta formato argentino ("1.234,56") y formato con punto ("1234.56").
 * Devuelve null si está vacío y NaN-string si es inválido.
 */
export function parsearNumero(entrada: string): string | null {
  const s = entrada.trim().replace(/\s/g, "");
  if (s === "") return null;
  let norm: string;
  if (s.includes(",")) norm = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) norm = s.replace(/\./g, ""); // "1.234.567" = miles
  else norm = s;
  return /^-?\d+(\.\d+)?$/.test(norm) ? norm : "NaN";
}

/** Campaña agrícola: "2026/2027" (años consecutivos). */
export function campaniaValida(nombre: string): boolean {
  const m = /^(\d{4})\/(\d{4})$/.exec(nombre.trim());
  return !!m && Number(m[2]) === Number(m[1]) + 1;
}

export function patenteValida(p: string): boolean {
  const s = p.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z]{3}\d{3}$/.test(s) || /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(s) || /^[A-Z0-9]{5,8}$/.test(s);
}

export function normalizarPatente(p: string): string {
  return p.toUpperCase().replace(/[\s-]/g, "");
}
