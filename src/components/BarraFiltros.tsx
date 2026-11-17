"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { guardarFiltrosAccion } from "@/app/(app)/vistas-acciones";

export interface FiltroBarra {
  clave: string;
  etiqueta: string;
  /** El control del filtro (input, select…) con su `name`; si no se muestra, no se envía. */
  nodo: React.ReactNode;
  /** Siempre visible (no se puede quitar), ej. el buscador. */
  siempre?: boolean;
}

/**
 * FB-206: barra de filtros donde cada usuario agrega o quita los filtros que quiere ver («Filtros»). La elección se
 * guarda por usuario y pantalla. Un filtro quitado deja de aplicarse (no se envía en el formulario).
 */
export function BarraFiltros({ pantalla, filtros, elegidos, porDefecto, ocultos, extra, limpiar, className = "mb-4" }: {
  pantalla: string; filtros: FiltroBarra[]; elegidos: string[]; porDefecto: string[];
  /** Campos ocultos que se conservan (solapa, vista…). */
  ocultos?: React.ReactNode;
  /** Botones o enlaces después de «Filtrar». */
  extra?: React.ReactNode;
  /** Enlace para limpiar los filtros. */
  limpiar?: string;
  className?: string;
}) {
  const [vis, setVis] = useState<string[]>(elegidos);
  const [abierto, setAbierto] = useState(false);
  const [, iniciar] = useTransition();
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera); document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);

  const guardar = (claves: string[] | null) => iniciar(async () => { await guardarFiltrosAccion(pantalla, claves); });
  const cambiar = (clave: string, si: boolean) => {
    const nuevos = filtros.map((f) => f.clave).filter((k) => (k === clave ? si : vis.includes(k)));
    setVis(nuevos); guardar(nuevos);
  };
  const opcionales = filtros.filter((f) => !f.siempre);
  const mostrados = filtros.filter((f) => f.siempre || vis.includes(f.clave));
  const cuantos = opcionales.filter((f) => vis.includes(f.clave)).length;

  return (
    <form className={`flex flex-wrap items-end gap-2 ${className}`}>
      {ocultos}
      {mostrados.map((f) => <div key={f.clave} className="flex flex-col" title={f.etiqueta}>{!f.siempre && <span className="text-xs text-gray-500">{f.etiqueta}</span>}{f.nodo}</div>)}
      <button className="btn-secundario">Filtrar</button>
      {opcionales.length > 0 && (
        <div className="relative" ref={caja}>
          <button type="button" className="btn-secundario" onClick={() => setAbierto((x) => !x)} aria-expanded={abierto}>Filtros ({cuantos}/{opcionales.length})</button>
          {abierto && (
            <div className="absolute left-0 z-30 mt-1 max-h-96 w-72 overflow-y-auto rounded-md border border-gray-200 bg-white p-3 shadow-lg">
              <p className="mb-2 text-xs text-gray-600">Elegí qué filtros ver. Se guarda para tu usuario.</p>
              {opcionales.map((f) => (
                <label key={f.clave} className="flex items-center gap-2 py-1 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={vis.includes(f.clave)} onChange={(e) => cambiar(f.clave, e.target.checked)} /> {f.etiqueta}
                </label>
              ))}
              <div className="mt-2 flex justify-between border-t pt-2 text-xs">
                <button type="button" className="text-marca-700 hover:underline" onClick={() => { const t = filtros.map((f) => f.clave); setVis(t); guardar(t); }}>Mostrar todos</button>
                <button type="button" className="text-marca-700 hover:underline" onClick={() => { setVis(porDefecto); guardar(null); }}>Los de siempre</button>
              </div>
            </div>
          )}
        </div>
      )}
      {extra}
      {limpiar && <a href={limpiar} className="self-center text-sm text-marca-700 hover:underline">Limpiar filtros</a>}
    </form>
  );
}
