"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// FB-243: cada concepto del estado de resultados (A. Ingresos, B. Costos variables…) se contrae para ver solo su total.
// Lo contraído se recuerda en este navegador.
const CLAVE = "rf-contraidos";
const Ctx = createContext<{ cerrados: Set<string>; alternar: (id: string) => void } | null>(null);

export function PlegablesRF({ secciones, children }: { secciones: string[]; children: ReactNode }) {
  const [cerrados, setCerrados] = useState<Set<string>>(new Set());
  useEffect(() => { try { setCerrados(new Set(JSON.parse(localStorage.getItem(CLAVE) ?? "[]"))); } catch { /* sin guardado */ } }, []);
  const guardar = (s: Set<string>) => { setCerrados(s); try { localStorage.setItem(CLAVE, JSON.stringify([...s])); } catch { /* sin guardado */ } };
  const alternar = (id: string) => { const s = new Set(cerrados); if (s.has(id)) s.delete(id); else s.add(id); guardar(s); };
  return (
    <Ctx.Provider value={{ cerrados, alternar }}>
      <div className="mb-2 flex flex-wrap gap-2 text-sm">
        <button type="button" className="btn-secundario !py-1" onClick={() => guardar(new Set(secciones))}>▸ Contraer todo (solo totales)</button>
        <button type="button" className="btn-secundario !py-1" onClick={() => guardar(new Set())}>▾ Expandir todo</button>
      </div>
      {children}
    </Ctx.Provider>
  );
}

/** Un concepto: el título (clic para contraer o abrir), sus renglones y su total (siempre visible). */
export function SeccionRF({ id, etiqueta, columnas, children, total }: { id: string; etiqueta: string; columnas: number; children: ReactNode; total: ReactNode }) {
  const c = useContext(Ctx);
  const cerrado = c?.cerrados.has(id) ?? false;
  return (
    <tbody>
      <tr className="cursor-pointer border-t-2 border-marca-200 hover:bg-marca-50/60" onClick={() => c?.alternar(id)} aria-expanded={!cerrado} title={cerrado ? "Ver el detalle" : "Contraer: ver solo el total"}>
        <td className="sticky left-0 z-10 whitespace-pre bg-white font-semibold text-marca-900"><span className="mr-1 inline-block w-4 text-marca-700" aria-hidden>{cerrado ? "▸" : "▾"}</span>{etiqueta}</td>
        <td colSpan={columnas - 1} className="text-right text-xs text-gray-500">{cerrado ? "contraído · tocá para ver el detalle" : ""}</td>
      </tr>
      {!cerrado && children}
      {total}
    </tbody>
  );
}
