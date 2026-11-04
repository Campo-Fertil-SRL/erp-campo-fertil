"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { detalleLineaAccion } from "./acciones";

type Item = { mes: string; fecha: string | null; camion: string; concepto: string; importe: number };
const $ = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const etiquetaMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fecha = (f: string) => f.split("-").reverse().join("/");

/**
 * Renglón del estado de resultados que, al hacerle clic, abre un popup con lo que lo compone mes a mes (FB-151):
 * viajes, comisiones, sueldos, ajustes, gastos, cargas de combustible, amortización…
 */
export function FilaDetalle({ linea, nombre, desde, hasta, camionId, className, children }: { linea: string; nombre: string; desde: string; hasta: string; camionId: number | null; className?: string; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    setItems(null);
    detalleLineaAccion(desde, hasta, linea, camionId).then((r) => { if (vigente) setItems(r.items); });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    window.addEventListener("keydown", esc);
    return () => { vigente = false; window.removeEventListener("keydown", esc); };
  }, [abierto, desde, hasta, linea, camionId]);
  const meses = items ? [...new Set(items.map((i) => i.mes))] : [];
  const total = items?.reduce((a, i) => a + i.importe, 0) ?? 0;

  return (
    <>
      <tr className={`${className ?? ""} cursor-pointer hover:bg-marca-50/60`} title="Clic para ver cómo está compuesto"
        onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) setAbierto(true); }}>
        {children}
      </tr>
      {abierto && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAbierto(false)}>
          <div className="tarjeta flex max-h-[85vh] w-full max-w-3xl flex-col p-0" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={nombre}>
            <div className="flex items-start justify-between border-b border-gray-100 p-4">
              <div>
                <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{nombre}</h2>
                <p className="text-xs text-gray-600">Cómo está compuesto{camionId ? "" : " (toda la flota)"} · {items ? `${items.length} renglón(es)` : "calculando…"}</p>
              </div>
              <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => setAbierto(false)}>Cerrar</button>
            </div>
            <div className="overflow-auto p-4">
              {!items ? <p className="text-sm text-gray-500">Calculando…</p> : items.length === 0 ? <p className="text-sm text-gray-500">No hay importes en este período.</p> : (
                <table className="tabla text-sm">
                  <thead><tr><th>Fecha</th>{!camionId && <th>Camión</th>}<th>Detalle</th><th className="text-right">Importe</th></tr></thead>
                  {meses.map((m) => {
                    const del = items.filter((i) => i.mes === m);
                    return (
                      <tbody key={m}>
                        <tr className="bg-marca-50 font-semibold text-marca-900"><td colSpan={camionId ? 2 : 3} className="uppercase">{etiquetaMes(m)}</td><td className="text-right">{$(del.reduce((a, i) => a + i.importe, 0))}</td></tr>
                        {del.map((i, k) => (
                          <tr key={k}>
                            <td className="whitespace-nowrap">{i.fecha ? fecha(i.fecha) : "—"}</td>
                            {!camionId && <td className="whitespace-nowrap">{i.camion}</td>}
                            <td>{i.concepto}</td>
                            <td className={`whitespace-nowrap text-right ${i.importe < 0 ? "text-red-700" : ""}`}>{$(i.importe)}</td>
                          </tr>
                        ))}
                      </tbody>
                    );
                  })}
                  <tfoot><tr className="border-t-2 font-semibold"><td colSpan={camionId ? 2 : 3}>Total</td><td className="text-right">{$(total)}</td></tr></tfoot>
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
