"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type OpcionCombo = { valor: string; etiqueta: string };

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Selector con búsqueda: se escribe y se filtran las opciones precargadas. Si se pasa `onCrear`
 * y lo escrito no existe, ofrece crearlo en el momento (queda marcado para completar la ficha).
 */
export function Combo({ id, name, label, opciones, valor, onChange, requerido, error, placeholder, onCrear, textoCrear = "Crear" }: {
  id: string;
  name: string;
  label: string;
  opciones: OpcionCombo[];
  valor: string;
  onChange: (valor: string) => void;
  requerido?: boolean;
  error?: string;
  placeholder?: string;
  onCrear?: (texto: string) => Promise<{ ok: true; opcion: OpcionCombo } | { ok: false; error: string }>;
  textoCrear?: string;
}) {
  const seleccionada = opciones.find((o) => o.valor === valor);
  const [texto, setTexto] = useState(seleccionada?.etiqueta ?? "");
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [creando, setCreando] = useState(false);
  const [errorCrear, setErrorCrear] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const lista = useId();

  // Si cambia el valor desde afuera (ej. el equipo propone su chofer), se muestra su etiqueta.
  useEffect(() => { if (!abierto) setTexto(seleccionada?.etiqueta ?? ""); }, [seleccionada?.etiqueta, abierto]);
  useEffect(() => {
    const cerrar = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("mousedown", cerrar);
    return () => document.removeEventListener("mousedown", cerrar);
  }, []);

  const q = normalizar(texto);
  const filtradas = useMemo(() => {
    if (!q || (seleccionada && texto === seleccionada.etiqueta)) return opciones.slice(0, 80);
    const palabras = q.split(/\s+/);
    return opciones.filter((o) => { const e = normalizar(o.etiqueta); return palabras.every((p) => e.includes(p)); }).slice(0, 80);
  }, [q, opciones, seleccionada, texto]);
  const existeExacta = opciones.some((o) => normalizar(o.etiqueta) === q || normalizar(o.etiqueta.split(" (")[0]) === q);
  const puedeCrear = !!onCrear && q.length >= 2 && !existeExacta;
  const items = [...filtradas.map((o) => ({ tipo: "op" as const, o })), ...(puedeCrear ? [{ tipo: "crear" as const, o: { valor: "", etiqueta: texto.trim() } }] : [])];

  const elegir = (o: OpcionCombo) => { onChange(o.valor); setTexto(o.etiqueta); setAbierto(false); setErrorCrear(null); };
  const crear = async () => {
    if (!onCrear) return;
    setCreando(true);
    const r = await onCrear(texto.trim());
    setCreando(false);
    if (r.ok) elegir(r.opcion);
    else setErrorCrear(r.error);
  };
  const confirmar = (i: number) => {
    const it = items[i];
    if (!it) return;
    if (it.tipo === "op") elegir(it.o);
    else void crear();
  };

  return (
    <div ref={caja} className="relative">
      <label className="etiqueta" htmlFor={id}>{label} {requerido && <span className="text-red-500">*</span>}</label>
      <input type="hidden" name={name} value={valor} />
      <input
        id={id}
        role="combobox"
        aria-expanded={abierto}
        aria-controls={lista}
        aria-autocomplete="list"
        autoComplete="off"
        value={texto}
        placeholder={placeholder ?? "Escribí para buscar…"}
        onFocus={(e) => { setAbierto(true); setActivo(0); e.currentTarget.select(); }}
        onChange={(e) => { setTexto(e.target.value); setAbierto(true); setActivo(0); setErrorCrear(null); if (!e.target.value) onChange(""); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAbierto(true); setActivo((a) => Math.min(a + 1, items.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && abierto) { e.preventDefault(); confirmar(activo); }
          else if (e.key === "Escape") { setAbierto(false); setTexto(seleccionada?.etiqueta ?? ""); }
          else if (e.key === "Tab" && abierto && filtradas.length === 1 && !seleccionada) elegir(filtradas[0]);
        }}
        onBlur={() => { setTimeout(() => { if (!caja.current?.contains(document.activeElement)) { setAbierto(false); if (!valor) setTexto(texto); } }, 150); }}
        className={`input ${error ? "!border-red-400" : ""} ${!valor && texto ? "!border-amber-400" : ""}`}
      />
      {abierto && items.length > 0 && (
        <ul id={lista} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-md border border-gray-200 bg-white py-1 text-sm shadow-lg">
          {items.map((it, i) => (
            <li
              key={it.tipo === "op" ? it.o.valor : "__crear"}
              role="option"
              aria-selected={i === activo}
              onMouseDown={(e) => { e.preventDefault(); confirmar(i); }}
              onMouseEnter={() => setActivo(i)}
              className={`cursor-pointer px-3 py-1.5 ${i === activo ? "bg-marca-50" : ""} ${it.tipo === "crear" ? "border-t border-gray-100 font-medium text-acento-700" : ""} ${it.tipo === "op" && it.o.valor === valor ? "font-medium text-marca-800" : ""}`}
            >
              {it.tipo === "op" ? it.o.etiqueta : creando ? "Creando…" : `+ ${textoCrear} “${it.o.etiqueta}”`}
            </li>
          ))}
        </ul>
      )}
      {abierto && !items.length && q && <p className="absolute z-30 mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-500 shadow">Sin resultados.</p>}
      {!valor && texto && !abierto && <p className="mt-1 text-xs text-amber-700">Elegí una opción de la lista{onCrear ? " o creala" : ""}.</p>}
      {(errorCrear || error) && <p className="mt-1 text-xs text-red-600">{errorCrear ?? error}</p>}
    </div>
  );
}
