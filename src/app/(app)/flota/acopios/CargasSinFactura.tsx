"use client";
// FB-404: botón que abre una ventana con las cargas sin factura: se tildan los remitos y se les asigna el N° de factura.
// FB-403: también se completa ahí el remito de las que no lo tienen.
import { useMemo, useState, useTransition } from "react";

export interface CargaSinFactura { id: number; fecha: string; iso: string; factura: string | null; remito: string; producto: string; detalle: string; litros: number; importe: number }
const fmt = (n: number, d = 0) => n.toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });

export function CargasSinFactura({ cargas, asignar, remito }: { cargas: CargaSinFactura[]; asignar: (ids: number[], factura: string) => Promise<string>; remito: (id: number, remito: string) => Promise<string> }) {
  const [abierto, setAbierto] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [factura, setFactura] = useState("");
  const [filtro, setFiltro] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  // FB-410: también las que ya tienen factura (para quitarla o cambiarla), y filtro por fechas
  const [modo, setModo] = useState<"sin" | "con" | "todas" | "tildadas">("sin");
  const [desde, setDesde] = useState(""), [hasta, setHasta] = useState("");
  const sinFac = cargas.filter((c) => !c.factura).length;
  const [rtos, setRtos] = useState<Record<number, string>>({});
  const [pend, start] = useTransition();
  const visibles = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    // FB-411: lo tildado se mantiene al cambiar los filtros (se puede armar la factura con remitos de varias fechas)
    if (modo === "tildadas") return cargas.filter((c) => sel.has(c.id));
    return cargas.filter((c) => (modo === "todas" || (modo === "sin" ? !c.factura : !!c.factura)) && (!desde || c.iso >= desde) && (!hasta || c.iso <= hasta)
      && (!t || `${c.fecha} ${c.remito} ${c.producto} ${c.detalle} ${c.factura ?? ""}`.toLowerCase().includes(t)));
  }, [cargas, filtro, modo, desde, hasta, sel]);
  const elegidas = cargas.filter((c) => sel.has(c.id));
  const tot = elegidas.reduce((a, c) => ({ l: a.l + c.litros, i: a.i + c.importe }), { l: 0, i: 0 });
  const correr = (f: () => Promise<string>) => start(async () => { try { setMsg(await f()); } catch (e) { setMsg((e as Error).message); } });
  return (
    <>
      <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => { setAbierto(true); setMsg(null); }}>Facturas · {sinFac} sin factura</button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label="Cargas sin factura" onClick={(e) => { if (e.target === e.currentTarget) setAbierto(false); }}>
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">Facturas de las cargas · {sinFac} sin factura</h3>
              <button type="button" className="text-xl leading-none text-gray-500" aria-label="Cerrar" onClick={() => setAbierto(false)}>×</button>
            </div>
            <div className="mb-2 flex flex-wrap items-end gap-2 text-sm">
              <label className="block"><span className="etiqueta">Mostrar</span><select value={modo} onChange={(e) => setModo(e.target.value as typeof modo)} className="input w-auto"><option value="sin">Sin factura</option><option value="con">Con factura</option><option value="todas">Todas</option><option value="tildadas">Solo las tildadas ({sel.size})</option></select></label>
              <label className="block"><span className="etiqueta">Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="input w-auto" /></label>
              <label className="block"><span className="etiqueta">Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="input w-auto" /></label>
              <label className="block"><span className="etiqueta">Buscar</span><input value={filtro} onChange={(e) => setFiltro(e.target.value)} className="input w-56" placeholder="Remito, fecha, dominio…" /></label>
              <label className="block"><span className="etiqueta">N° de factura</span><input value={factura} onChange={(e) => setFactura(e.target.value)} className="input w-40" placeholder="Ej. 61-2862" /></label>
              <button type="button" className="btn-primario" disabled={pend || !sel.size || !factura.trim()} onClick={() => correr(async () => { const r = await asignar([...sel], factura); setSel(new Set()); return r; })}>
                {pend ? "Guardando…" : `Asignar factura${sel.size ? ` a ${sel.size}` : ""}`}
              </button>
              <button type="button" className="btn-secundario" disabled={pend || !elegidas.some((c) => c.factura)} onClick={() => { if (confirm(`¿Quitar la factura de ${elegidas.filter((c) => c.factura).length} remito(s)? Quedan sin factura.`)) correr(async () => { const r = await asignar(elegidas.filter((c) => c.factura).map((c) => c.id), ""); setSel(new Set()); return r; }); }}>Quitar factura</button>
              {sel.size > 0 && (() => { const fuera = elegidas.filter((c) => !visibles.some((v) => v.id === c.id)).length; return (
                <span className="pb-2 text-gray-600"><b>{sel.size} tildadas</b>{fuera ? ` (${fuera} fuera de este filtro)` : ""} · {fmt(tot.l)} l · $ {fmt(tot.i, 2)} <button type="button" className="ml-1 text-xs underline" onClick={() => setSel(new Set())}>destildar todas</button></span>
              ); })()}
            </div>
            {msg && <p className={`mb-2 text-sm ${/^Error|No se/.test(msg) ? "text-red-700" : "text-green-700"}`}>{msg}</p>}
            <div className="overflow-auto">
              {!visibles.length ? <p className="p-3 text-sm text-gray-500">No hay cargas {modo === "sin" ? "sin factura" : modo === "con" ? "con factura" : ""}{filtro || desde || hasta ? " con esos filtros" : ""}.</p> : (
                <table className="tabla text-sm">
                  <thead className="sticky top-0"><tr>
                    <th><input type="checkbox" aria-label="Elegir todas" checked={visibles.length > 0 && visibles.every((c) => sel.has(c.id))} onChange={(e) => setSel(e.target.checked ? new Set([...sel, ...visibles.map((c) => c.id)]) : new Set([...sel].filter((i) => !visibles.some((c) => c.id === i))))} /></th>
                    <th>Fecha</th><th>Remito</th><th>Factura</th><th>Producto</th><th>Detalle</th><th className="text-right">Litros</th><th className="text-right">Importe</th>
                  </tr></thead>
                  <tbody>{visibles.map((c) => (
                    <tr key={c.id} className={sel.has(c.id) ? "bg-marca-50" : ""}>
                      <td><input type="checkbox" checked={sel.has(c.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(c.id); else n.delete(c.id); setSel(n); }} aria-label={`Elegir el remito ${c.remito}`} /></td>
                      <td className="whitespace-nowrap">{c.fecha}</td>
                      <td className="whitespace-nowrap">{c.remito || (
                        <span className="flex items-center gap-1">
                          <input value={rtos[c.id] ?? ""} onChange={(e) => setRtos({ ...rtos, [c.id]: e.target.value })} className="input w-36 !py-0.5 text-xs" placeholder="Completar Rto" aria-label="Remito" />
                          <button type="button" className="text-xs text-marca-700 underline" disabled={pend || !(rtos[c.id] ?? "").trim()} onClick={() => correr(() => remito(c.id, rtos[c.id]))}>Guardar</button>
                        </span>
                      )}</td>
                      <td className="whitespace-nowrap text-xs">{c.factura ?? <span className="text-amber-700">sin factura</span>}</td>
                      <td className="text-xs">{c.producto}</td><td className="text-xs">{c.detalle}</td>
                      <td className="text-right">{fmt(c.litros)}</td><td className="whitespace-nowrap text-right">$ {fmt(c.importe, 2)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
