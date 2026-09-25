/** CSV compatible con Excel en español: separador ";" y BOM UTF-8. */
export function aCsv(encabezados: string[], filas: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`; // evita inyección de fórmulas
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [encabezados, ...filas].map((f) => f.map(esc).join(";")).join("\r\n");
}
