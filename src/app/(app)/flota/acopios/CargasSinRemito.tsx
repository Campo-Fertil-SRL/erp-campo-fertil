"use client";
// FB-432: ventana con las cargas sin N° de remito (como la de las facturas): filtros por fecha y búsqueda, y a cada una
// se le escribe su remito; también se corrigen los que ya tienen. Se guardan todos los escritos de una vez.
import { useMemo, useState, useTransition } from "react";
import type { CargaSinFactura } from "./CargasSinFactura";

const $ = (v: number) => v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CargasSinRemito({ cargas, guardar }: { cargas: CargaSinFactura[]; guardar: (items: { id: number; remito: string }[]) => Promise<string> }) {
  const [abierto, setAbierto] = useState(false);
  const [modo, setModo] = useState<"sin" | "todas">("sin");
  const [desde, setDesde] = useState(""), [hasta, setHasta] = useState(""), [filtro, setFiltro] = useState("");
  const [rtos, setRtos] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, start] = useTransition();
  const sinRto = cargas.filter((c) => !c.remito).length;
  const visibles = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return cargas.filter((c) => (modo === "todas" || !c.remito) && (!desde || c.iso >= desde) && (!hasta || c.iso <= hasta)
      && (!t || `${c.fecha} ${c.remito} ${c.producto} ${c.detalle} ${c.factura ?? ""}`.toLowerCase().includes(t)));
  }, [cargas, modo, desde, hasta, filtro]);
  // Los escritos (aunque queden fuera del filtro) que cambian el remito de la carga
  const cambios = Object.entries(rtos).map(([id, r]) => ({ id: Number(id), remito: r.trim() })).filter((x) => { const c = cargas.find((y) => y.id === x.id); return c && x.remito !== c.remito; });
  return (
    <>
      <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => { setAbierto(true); setMsg(null); }}>Remitos · {sinRto} sin remito</button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label="Cargas sin remito" onClick={(e) => { if (e.target === e.currentTarget) setAbierto(false); }}>
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">Remitos de las cargas · {sinRto} sin remito</h3>
              <button type="button" className="text-xl leading-none text-gray-500" aria-label="Cerrar" onClick={() => setAbierto(false)}>×</button>
            </div>
            <div className="mb-2 flex flex-wrap items-end gap-2 text-sm">
              <label className="block"><span className="etiqueta">Mostrar</span><select value={modo} onChange={(e) => setModo(e.target.value as typeof modo)} className="input w-auto"><option value="sin">Sin remito</option><option value="todas">Todas (para corregir)</option></select></label>
              <label className="block"><span className="etiqueta">Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="input w-auto" /></label>
              <label className="block"><span className="etiqueta">Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="input w-auto" /></label>
              <label className="block"><span className="etiqueta">Buscar</span><input value={filtro} onChange={(e) => setFiltro(e.target.value)} className="input w-56" placeholder="Fecha, dominio, producto, factura…" /></label>
              <button type="button" className="btn-primario" disabled={pend || !cambios.length} onClick={() => start(async () => { try { setMsg(await guardar(cambios)); setRtos({}); } catch (e) { setMsg((e as Error).message); } })}>Guardar {cambios.length ? `${cambios.length} remito(s)` : "remitos"}</button>
            </div>
            {msg && <p className="mb-2 text-sm text-green-800">{msg}</p>}
            <div className="overflow-auto">
              {!visibles.length ? <p className="p-3 text-sm text-gray-500">No hay cargas {modo === "sin" ? "sin remito" : ""}{filtro || desde || hasta ? " con esos filtros" : ""}.</p> : (
                <table className="tabla text-sm">
                  <thead><tr><th>Fecha</th><th>N° de remito</th><th>Factura</th><th>Producto</th><th>Detalle</th><th className="text-right">Litros</th><th className="text-right">Importe</th></tr></thead>
                  <tbody>{visibles.map((c) => (
                    <tr key={c.id} className={rtos[c.id] !== undefined && rtos[c.id].trim() !== c.remito ? "bg-marca-50" : ""}>
                      <td className="whitespace-nowrap">{c.fecha}</td>
                      <td><input value={rtos[c.id] ?? c.remito} onChange={(e) => setRtos({ ...rtos, [c.id]: e.target.value })} className="input w-40 !py-0.5 text-sm" placeholder="Ej. 0065-00022176" aria-label={`Remito de la carga del ${c.fecha}`} /></td>
                      <td className="text-xs">{c.factura ?? <span className="text-gray-400">—</span>}</td>
                      <td className="text-xs">{c.producto}</td><td className="text-xs">{c.detalle}</td>
                      <td className="text-right">{c.litros ? c.litros.toLocaleString("es-AR") : "—"}</td><td className="text-right">$ {$(c.importe)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
            <p className="mt-2 text-xs text-gray-500">Escribí el N° de remito de cada carga y tocá «Guardar». Se guardan también los escritos que quedaron fuera del filtro.</p>
          </div>
        </div>
      )}
    </>
  );
}
