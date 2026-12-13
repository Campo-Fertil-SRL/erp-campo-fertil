"use client";
// FB-404: las cargas sin recibo, agrupadas por factura: al tildar una factura se eligen todas sus cargas (el recibo
// del proveedor cubre facturas).
import { useState } from "react";

export interface CargaRecibo { id: number; fecha: string; remito: string; factura: string | null; litros: number; importe: number; acopio: string }
const fmt = (n: number, d = 0) => n.toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });

export function CargasRecibo({ cargas }: { cargas: CargaRecibo[] }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  if (!cargas.length) return <p className="text-gray-500">No hay cargas a cuenta del canje sin recibo.</p>;
  const grupos = [...new Map(cargas.map((c) => [c.factura ?? "", [] as CargaRecibo[]])).keys()].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b))
    .map((f) => ({ factura: f, cargas: cargas.filter((c) => (c.factura ?? "") === f) }));
  const total = cargas.filter((c) => sel.has(c.id)).reduce((a, c) => a + c.importe, 0);
  const marcar = (ids: number[], si: boolean) => setSel((s) => { const n = new Set(s); for (const i of ids) { if (si) n.add(i); else n.delete(i); } return n; });
  return (
    <div className="space-y-2">
      {sel.size > 0 && <p className="font-medium">Elegidas: {sel.size} carga(s) · $ {fmt(total, 2)} <span className="font-normal text-gray-500">(si dejás vacío el monto, se usa esta suma)</span></p>}
      {grupos.map((g) => {
        const ids = g.cargas.map((c) => c.id), todas = ids.every((i) => sel.has(i));
        const tot = g.cargas.reduce((a, c) => ({ l: a.l + c.litros, i: a.i + c.importe }), { l: 0, i: 0 });
        return (
          <details key={g.factura || "sin"} className="rounded border border-gray-200 p-2">
            <summary className="cursor-pointer">
              <label className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <input type="checkbox" checked={todas} onChange={(e) => marcar(ids, e.target.checked)} />
                <b>{g.factura ? `Factura ${g.factura}` : "Sin factura"}</b>
              </label>
              <span className="ml-2 text-gray-600">{g.cargas.length} remito(s) · {fmt(tot.l)} l · $ {fmt(tot.i, 2)}</span>
            </summary>
            <div className="mt-1 pl-6">
              {g.cargas.map((c) => (
                <label key={c.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="carga" value={c.id} checked={sel.has(c.id)} onChange={(e) => marcar([c.id], e.target.checked)} /> {c.fecha} · {c.remito || "sin remito"} · {fmt(c.litros)} l · $ {fmt(c.importe, 2)} · {c.acopio}</label>
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}
