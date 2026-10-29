"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

/**
 * Suma de renglones elegidos con Ctrl + clic (Cmd + clic en Mac) (FB-101). Envuelve una tabla cuyas filas tienen
 * `data-suma-clave` y `data-suma-importe`; resalta las elegidas y muestra cantidad, a favor, en contra y neto.
 * Ctrl + clic sobre un enlace sigue abriéndolo en otra pestaña. Esc o «Limpiar» desmarcan todo. La suma queda flotando
 * abajo y al centro de la pantalla (FB-112/117), así se ve aunque la tabla sea larga.
 */
export function SumaSeleccion({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [elegidos, setElegidos] = useState<Map<string, number>>(new Map());

  // Resalta las filas elegidas (las filas las dibuja el servidor)
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>("[data-suma-clave]").forEach((tr) => {
      const on = elegidos.has(tr.dataset.sumaClave!);
      tr.classList.toggle("!bg-marca-100", on); // color de la empresa, un poco más fuerte que el del mouse
      tr.setAttribute("aria-selected", on ? "true" : "false");
    });
  }, [elegidos]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setElegidos(new Map()); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const clic = (e: React.MouseEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const t = e.target as HTMLElement;
    if (t.closest("a, button, input, select")) return;
    const tr = t.closest<HTMLElement>("[data-suma-clave]");
    if (!tr) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    const k = tr.dataset.sumaClave!, v = Number(tr.dataset.sumaImporte);
    setElegidos((m) => { const n = new Map(m); if (n.has(k)) n.delete(k); else n.set(k, Number.isFinite(v) ? v : 0); return n; });
  };

  const valores = [...elegidos.values()];
  const aFavor = valores.filter((v) => v > 0).reduce((a, v) => a + v, 0);
  const enContra = valores.filter((v) => v < 0).reduce((a, v) => a + v, 0);
  const neto = aFavor + enContra;
  return (
    <div ref={ref} onClick={clic} onMouseDown={(e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }}>
      {children}
      {elegidos.size > 0 ? (
        <div role="status" className="fixed bottom-4 left-1/2 z-30 flex w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 flex-wrap md:left-[calc(50%+7.5rem)] items-center gap-x-5 gap-y-1 rounded-lg border border-marca-200 bg-white px-4 py-2.5 text-sm shadow-lg">
          <b>{elegidos.size} seleccionado(s)</b>
          <span className="text-green-700">A favor: {pesos(aFavor)}</span>
          <span className="text-red-700">En contra: {pesos(enContra)}</span>
          <span className={`font-semibold ${neto < 0 ? "text-red-700" : ""}`}>Neto: {pesos(neto)}</span>
          <button type="button" className="ml-auto text-xs text-marca-700 hover:underline" onClick={() => setElegidos(new Map())}>Limpiar (Esc)</button>
        </div>
      ) : <p className="mt-2 text-xs text-gray-500">Ctrl + clic sobre los renglones para ir sumándolos.</p>}
    </div>
  );
}
