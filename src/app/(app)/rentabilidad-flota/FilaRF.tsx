"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { detalleAccion } from "./acciones";

type Item = { mes: string; fecha: string | null; equipo: string; concepto: string; reparto: string | null; estimado: boolean; origen: string; href: string | null; importe: number };
type Vista = "detalle" | "equipo" | "origen";
const $ = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const etiquetaMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fecha = (f: string) => f.split("-").reverse().join("/");

/**
 * Renglón del estado de resultados de la flota: clic en un mes (o en el nombre/total: todo el período) → popup con
 * cada importe que lo compone, su origen (con enlace al movimiento) y, si es una parte, de dónde sale el reparto.
 */
export function FilaRF({ qs, linea, nombre, className, children }: { qs: string; linea: string; nombre: string; className?: string; children: ReactNode }) {
  const [abierto, setAbierto] = useState<{ mes: string | null } | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [vista, setVista] = useState<Vista>("detalle");
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    setItems(null);
    detalleAccion(qs, linea, abierto.mes).then((r) => { if (vigente) setItems(r.items); });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(null); };
    window.addEventListener("keydown", esc);
    return () => { vigente = false; window.removeEventListener("keydown", esc); };
  }, [abierto, qs, linea]);
  const grupos = !items || vista === "detalle" ? null : [...items.reduce((m, i) => { const k = vista === "equipo" ? i.equipo : i.origen; const g = m.get(k) ?? { cantidad: 0, importe: 0 }; g.cantidad++; g.importe += i.importe; m.set(k, g); return m; }, new Map<string, { cantidad: number; importe: number }>())].sort((a, b) => b[1].importe - a[1].importe);
  const total = items?.reduce((a, i) => a + i.importe, 0) ?? 0;
  return (
    <>
      <tr className={`${className ?? ""} cursor-pointer hover:bg-marca-50/60`} title="Clic en un mes para ver cómo está compuesto (en el nombre o el total: todo el período)"
        onClick={(e) => { const td = (e.target as HTMLElement).closest("td"); const mes = td?.getAttribute("data-mes"); setAbierto({ mes: mes && mes !== "total" ? mes : null }); }}>
        {children}
      </tr>
      {abierto && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAbierto(null)}>
          <div className="tarjeta flex max-h-[85vh] w-full max-w-4xl flex-col p-0" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={nombre}>
            <div className="flex items-start justify-between border-b border-gray-100 p-4">
              <div>
                <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{nombre}</h2>
                <p className="text-xs text-gray-600">{abierto.mes ? etiquetaMes(abierto.mes).toUpperCase() : "Todo el período"} · {items ? `${items.length} importe(s)` : "calculando…"}</p>
              </div>
              <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => setAbierto(null)}>Cerrar</button>
            </div>
            {items && items.length > 0 && (
              <div className="flex flex-wrap gap-4 border-b border-gray-100 px-4 py-2 text-sm">
                <span className="text-gray-600">Ver:</span>
                {([["detalle", "Detalle"], ["equipo", "Por equipo"], ["origen", "Por origen"]] as [Vista, string][]).map(([k, t]) => <label key={k} className="flex items-center gap-1"><input type="radio" checked={vista === k} onChange={() => setVista(k)} /> {t}</label>)}
              </div>
            )}
            <div className="overflow-auto p-4">
              {!items ? <p className="text-sm text-gray-500">Calculando…</p> : !items.length ? <p className="text-sm text-gray-500">No hay importes.</p> : (
                <table className="tabla text-sm">
                  {grupos ? (
                    <>
                      <thead><tr><th>{vista === "equipo" ? "Equipo" : "Origen"}</th><th className="text-right">Cant.</th><th className="text-right">Importe</th></tr></thead>
                      <tbody>{grupos.map(([k, g]) => <tr key={k}><td>{k}</td><td className="text-right">{g.cantidad}</td><td className="whitespace-nowrap text-right">{$(g.importe)}</td></tr>)}</tbody>
                    </>
                  ) : (
                    <>
                      <thead><tr><th>Fecha</th><th>Equipo</th><th>Concepto</th><th>Origen</th><th className="text-right">Importe</th></tr></thead>
                      <tbody>
                        {items.map((i, k) => (
                          <tr key={k}>
                            <td className="whitespace-nowrap">{i.fecha ? fecha(i.fecha) : etiquetaMes(i.mes)}</td>
                            <td className="whitespace-nowrap">{i.equipo}</td>
                            <td>{i.concepto}{i.estimado && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">estimado</span>}{i.reparto && <div className="text-xs text-gray-500">{i.reparto}</div>}</td>
                            <td className="whitespace-nowrap">{i.href ? <a className="text-marca-700 hover:underline" href={i.href}>{i.origen}</a> : i.origen}</td>
                            <td className={`whitespace-nowrap text-right ${i.importe < 0 ? "text-red-700" : ""}`}>{$(i.importe)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </>
                  )}
                  <tfoot><tr className="border-t-2 font-semibold"><td colSpan={grupos ? 2 : 4}>Total</td><td className="text-right">{$(total)}</td></tr></tfoot>
                </table>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
