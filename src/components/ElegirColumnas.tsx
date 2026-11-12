"use client";
import { useEffect, useRef, useState } from "react";
import type { ColumnaTV } from "@/lib/tabla";

interface Props {
  columnas: ColumnaTV[];
  elegidas: string[];
  onCambiar: (claves: string[]) => void;
  onMostrarTodas: () => void;
  onRestablecer: () => void;
  onCerrar: () => void;
}

const nombre = (c: ColumnaTV) => c.titulo || "(tilde de selección)";

/**
 * FB-175: ventana para elegir y ordenar las columnas. A la izquierda las que se muestran, en una sola lista y en el
 * orden de la tabla (se arrastran o se mueven con los botones); a la derecha las demás, con buscador, para agregarlas.
 * Los cambios se ven en la tabla al momento.
 */
export function ElegirColumnas({ columnas, elegidas: todas, onCambiar: cambiar, onMostrarTodas, onRestablecer, onCerrar }: Props) {
  const [buscar, setBuscar] = useState("");
  const [arrastrada, setArrastrada] = useState<string | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [resaltada, setResaltada] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    document.addEventListener("keydown", tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => { document.removeEventListener("keydown", tecla); document.body.style.overflow = antes; };
  }, [onCerrar]);

  const col = (k: string) => columnas.find((c) => c.clave === k);
  // La columna del tilde de selección (fija y sin título) queda siempre primera: no se lista ni se mueve
  const anclada = (k: string) => { const c = col(k); return !!c?.fija && !c.titulo; };
  const fijasInicio = todas.filter(anclada);
  const elegidas = todas.filter((k) => !anclada(k));
  const onCambiar = (l: string[]) => cambiar([...fijasInicio, ...l]);
  const visibles = elegidas.map(col).filter((c): c is ColumnaTV => !!c);
  const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const otras = columnas.filter((c) => !todas.includes(c.clave) && norm(nombre(c)).includes(norm(buscar)));

  const llevar = (k: string, destino: number) => {
    const l = elegidas.filter((x) => x !== k);
    const d = Math.max(0, Math.min(destino, l.length));
    l.splice(d, 0, k);
    onCambiar(l);
    setResaltada(k);
  };
  const quitar = (k: string) => onCambiar(elegidas.filter((x) => x !== k));
  const agregar = (k: string) => { onCambiar([...elegidas, k]); setResaltada(k); };

  const boton = "flex h-7 w-7 items-center justify-center rounded text-gray-500 hover:bg-marca-50 hover:text-marca-700 disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="titulo-columnas" className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-lg bg-white shadow-xl outline-none">
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
          <div>
            <h2 id="titulo-columnas" className="text-lg font-semibold text-marca-900">Columnas</h2>
            <p className="text-sm text-gray-500">Arrastrá las columnas para ordenarlas (o usá las flechas). La primera de la lista es la primera de la tabla.</p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded px-2 text-2xl leading-none text-gray-400 hover:text-gray-700" aria-label="Cerrar">×</button>
        </div>

        <div className="grid min-h-0 flex-1 gap-4 overflow-hidden p-5 md:grid-cols-[3fr_2fr]">
          <section className="flex min-h-0 flex-col">
            <h3 className="mb-2 text-sm font-semibold text-gray-700">Se muestran ({visibles.length})</h3>
            <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1" onDragOver={(e) => e.preventDefault()}>
              {visibles.map((c, i) => (
                <li
                  key={c.clave}
                  draggable
                  onDragStart={(e) => { setArrastrada(c.clave); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.clave); }}
                  onDragEnd={() => { setArrastrada(null); setSobre(null); }}
                  onDragOver={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setSobre(e.clientY < r.top + r.height / 2 ? i : i + 1); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (arrastrada && sobre !== null) { const desde = elegidas.indexOf(arrastrada); llevar(arrastrada, sobre > desde ? sobre - 1 : sobre); }
                    setArrastrada(null); setSobre(null);
                  }}
                  className={`flex items-center gap-2 rounded border bg-white px-2 py-1.5 text-sm transition-colors ${arrastrada === c.clave ? "opacity-40" : ""} ${resaltada === c.clave ? "border-marca-400 bg-marca-50" : "border-gray-200"} ${sobre === i && arrastrada ? "shadow-[0_-3px_0_0_var(--color-marca-600)]" : ""} ${sobre === i + 1 && i === visibles.length - 1 && arrastrada ? "shadow-[0_3px_0_0_var(--color-marca-600)]" : ""}`}
                >
                  <span className="cursor-grab select-none px-1 text-gray-400 active:cursor-grabbing" aria-hidden>⋮⋮</span>
                  <span className="w-6 text-right text-xs tabular-nums text-gray-400">{i + 1}</span>
                  <span className={`flex-1 ${c.titulo ? "" : "italic text-gray-500"}`}>{nombre(c)}</span>
                  <button type="button" className={boton} disabled={i === 0} onClick={() => llevar(c.clave, 0)} title="Al principio" aria-label={`${nombre(c)}: al principio`}>⤒</button>
                  <button type="button" className={boton} disabled={i === 0} onClick={() => llevar(c.clave, i - 1)} title="Subir" aria-label={`Subir ${nombre(c)}`}>↑</button>
                  <button type="button" className={boton} disabled={i === visibles.length - 1} onClick={() => llevar(c.clave, i + 1)} title="Bajar" aria-label={`Bajar ${nombre(c)}`}>↓</button>
                  <button type="button" className={boton} disabled={i === visibles.length - 1} onClick={() => llevar(c.clave, visibles.length - 1)} title="Al final" aria-label={`${nombre(c)}: al final`}>⤓</button>
                  <button type="button" className={`${boton} hover:!bg-red-50 hover:!text-red-700`} disabled={c.fija} onClick={() => quitar(c.clave)} title={c.fija ? "Esta columna no se puede sacar" : "Sacar"} aria-label={`Sacar ${nombre(c)}`}>✕</button>
                </li>
              ))}
            </ol>
          </section>

          <section className="flex min-h-0 flex-col">
            <h3 className="mb-2 text-sm font-semibold text-gray-700">Otras columnas ({columnas.length - todas.length})</h3>
            <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar columna…" className="input mb-2 !py-1.5 text-sm" aria-label="Buscar columna" />
            <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {otras.map((c) => (
                <li key={c.clave}>
                  <button type="button" onClick={() => agregar(c.clave)} className="flex w-full items-center gap-2 rounded border border-dashed border-gray-200 px-2 py-1.5 text-left text-sm text-gray-600 hover:border-marca-400 hover:bg-marca-50 hover:text-marca-800">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-marca-100 text-marca-700" aria-hidden>+</span>
                    <span className="flex-1">{nombre(c)}</span>
                  </button>
                </li>
              ))}
              {!otras.length && <li className="px-2 py-3 text-sm text-gray-400">{buscar ? "Ninguna columna con ese nombre." : "Se muestran todas las columnas."}</li>}
            </ul>
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 px-5 py-3 text-sm">
          <button type="button" className="text-marca-700 hover:underline" onClick={onMostrarTodas}>Mostrar todas</button>
          <button type="button" className="text-marca-700 hover:underline" onClick={onRestablecer}>Restablecer</button>
          <span className="text-xs text-gray-500">Las filas se ordenan tocando el título de la columna en la tabla.</span>
          <button type="button" className="btn-primario ml-auto" onClick={onCerrar}>Listo</button>
        </div>
      </div>
    </div>
  );
}
