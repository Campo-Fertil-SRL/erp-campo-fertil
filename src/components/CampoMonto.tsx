"use client";
// Campo de importe con formato argentino mientras se escribe (FB-067): puntos de miles y coma decimal
// ("1.234.567,89"). Lo que se envía al servidor es el número sin formato ("1234567.89") en un campo oculto con
// el mismo nombre, así ninguna validación del servidor cambia. Un punto tipeado (teclado numérico) se toma
// como coma decimal; al pegar "1234.56" o "1.234,56" se interpreta bien.
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

/** Texto en cualquier formato ("1.234,5", "1234.5", 1234.5) → número sin formato con punto decimal ("1234.5"); "" si no es número. */
export function montoSinFormato(v: unknown): string {
  const s = String(v ?? "").trim().replace(/\s|\$/g, "");
  if (!s) return "";
  let n: string;
  if (s.includes(",")) n = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) n = s.replace(/\./g, "");
  else n = s;
  return /^-?\d+(\.\d+)?$/.test(n) ? n : "";
}

/** "1234567.8" → "1.234.567,8" (respeta los decimales tal como están, para no mover lo que se está escribiendo). */
export function formatearMonto(sinFormato: string): string {
  if (!sinFormato) return "";
  const neg = sinFormato.startsWith("-");
  const [ent, dec] = sinFormato.replace(/^-/, "").split(".");
  return `${neg ? "-" : ""}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${dec !== undefined ? `,${dec}` : ""}`;
}

/** Reformatea lo tipeado y calcula dónde queda el cursor (contando dígitos y la coma que había antes de él). */
export function reformatearMonto(valor: string, cursor: number, anterior: string, decimales: number) {
  let v = valor;
  const agregado = valor.length - anterior.length;
  // Punto tipeado (teclado numérico) → coma decimal
  if (agregado === 1 && valor[cursor - 1] === "." && !anterior.includes(",")) v = `${valor.slice(0, cursor - 1)},${valor.slice(cursor)}`;
  // Pegado con punto decimal ("1234.56")
  else if (agregado > 1 && !v.includes(",")) { const m = /\.(\d{1,2})$/.exec(v); if (m && !/^\d{1,3}(\.\d{3})+$/.test(v)) v = `${v.slice(0, m.index)},${m[1]}`; }
  const neg = v.trim().startsWith("-");
  const i = v.indexOf(",");
  let ent = (i >= 0 ? v.slice(0, i) : v).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const dec = i >= 0 ? v.slice(i + 1).replace(/\D/g, "").slice(0, decimales) : null;
  if (!ent && dec !== null) ent = "0";
  const texto = ent ? `${neg ? "-" : ""}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${dec !== null && decimales > 0 ? `,${dec}` : ""}` : neg ? "-" : "";
  const sinFormato = ent ? `${neg ? "-" : ""}${ent}${dec ? `.${dec}` : ""}` : "";
  // Cursor: misma cantidad de dígitos (y coma) a su izquierda que antes del formato
  const marcas = v.slice(0, cursor).replace(/[^\d,]/g, "").replace(/^0+(?=\d)/, "").length;
  let pos = 0, vistos = 0;
  while (pos < texto.length && vistos < marcas) { if (/[\d,]/.test(texto[pos])) vistos++; pos++; }
  return { texto, sinFormato, cursor: marcas ? pos : texto.startsWith("-") ? 1 : 0 };
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type" | "name"> & {
  name?: string;
  /** Controlado: el número sin formato (o con formato: se normaliza). */
  value?: string | number | null;
  defaultValue?: string | number | null;
  /** Recibe el número sin formato ("1234.5") en cada cambio. */
  onValor?: (valor: string) => void;
  decimales?: number;
};

export function CampoMonto({ name, value, defaultValue, onValor, decimales = 2, className = "input", ...resto }: Props) {
  const controlado = value !== undefined;
  const [interno, setInterno] = useState(() => montoSinFormato(defaultValue));
  const valor = controlado ? montoSinFormato(value) : interno;
  const [texto, setTexto] = useState(() => formatearMonto(valor));
  const ref = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);

  // Si el valor cambia desde afuera (ej. «imputar todo»), se muestra con formato
  useEffect(() => {
    if (montoSinFormato(texto.replace(/,$/, "")) !== valor) setTexto(formatearMonto(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  useEffect(() => {
    if (cursor.current !== null && ref.current && document.activeElement === ref.current) {
      try { ref.current.setSelectionRange(cursor.current, cursor.current); } catch { /* algunos navegadores no lo permiten */ }
      cursor.current = null;
    }
  });

  return (
    <>
      <input
        {...resto}
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={className}
        value={texto}
        onChange={(e) => {
          const r = reformatearMonto(e.target.value, e.target.selectionStart ?? e.target.value.length, texto, decimales);
          cursor.current = r.cursor;
          setTexto(r.texto);
          if (!controlado) setInterno(r.sinFormato);
          onValor?.(r.sinFormato);
        }}
      />
      {name && <input type="hidden" name={name} value={valor} />}
    </>
  );
}
