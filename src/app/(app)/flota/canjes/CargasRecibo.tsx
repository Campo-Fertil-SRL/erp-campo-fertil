"use client";
// FB-404/412: el recibo del proveedor se aplica a FACTURAS: por cada una, el monto que aplica (una factura se puede pagar
// en partes, en varios recibos). Las cargas que todavía no tienen factura se pueden tildar enteras, como antes.
import { useState } from "react";

export interface FacturaRecibo { factura: string; total: number; aplicado: number; saldo: number; cargas: number; litros: number; desde: string; hasta: string }
export interface CargaRecibo { id: number; fecha: string; remito: string; litros: number; importe: number; acopio: string }
const fmt = (n: number, d = 0) => n.toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;

export function CargasRecibo({ facturas, sinFactura }: { facturas: FacturaRecibo[]; sinFactura: CargaRecibo[] }) {
  const [montos, setMontos] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [filtro, setFiltro] = useState("");
  const abiertas = facturas.filter((f) => f.saldo > 0.005);
  const visibles = abiertas.filter((f) => !filtro.trim() || f.factura.toLowerCase().includes(filtro.trim().toLowerCase()));
  const total = Object.values(montos).reduce((a, m) => a + num(m), 0) + sinFactura.filter((c) => sel.has(c.id)).reduce((a, c) => a + c.importe, 0);
  if (!abiertas.length && !sinFactura.length) return <p className="text-gray-500">No hay facturas ni cargas a cuenta del canje pendientes de pago.</p>;
  return (
    <div className="space-y-2">
      {total > 0 && <p className="font-medium">A aplicar: $ {fmt(total, 2)} <span className="font-normal text-gray-500">(si dejás vacío el monto del recibo, se usa esta suma)</span></p>}
      {abiertas.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-2"><b>Facturas con saldo ({abiertas.length})</b><input value={filtro} onChange={(e) => setFiltro(e.target.value)} className="input w-40 !py-0.5 text-xs" placeholder="Buscar factura" /></div>
          <table className="tabla text-xs">
            <thead><tr><th /><th>Factura</th><th>Fechas</th><th className="text-right">Remitos</th><th className="text-right">Litros</th><th className="text-right">Total</th><th className="text-right">Ya aplicado</th><th className="text-right">Falta</th><th className="text-right">Aplicar $</th></tr></thead>
            <tbody>{visibles.map((f) => {
              const on = montos[f.factura] !== undefined;
              return (
                <tr key={f.factura} className={on ? "bg-marca-50" : ""}>
                  <td><input type="checkbox" checked={on} aria-label={`Aplicar a la factura ${f.factura}`} onChange={(e) => setMontos((m) => { const n = { ...m }; if (e.target.checked) n[f.factura] = f.saldo.toFixed(2).replace(".", ","); else delete n[f.factura]; return n; })} /></td>
                  <td className="whitespace-nowrap font-medium">{f.factura}</td>
                  <td className="whitespace-nowrap">{f.desde === f.hasta ? f.desde : `${f.desde} a ${f.hasta}`}</td>
                  <td className="text-right">{f.cargas}</td><td className="text-right">{fmt(f.litros)}</td>
                  <td className="text-right">$ {fmt(f.total, 2)}</td><td className="text-right">{f.aplicado > 0 ? `$ ${fmt(f.aplicado, 2)}` : "—"}</td>
                  <td className="text-right font-medium">$ {fmt(f.saldo, 2)}</td>
                  <td className="text-right">{on && <input name={`fac__${f.factura}`} value={montos[f.factura]} onChange={(e) => setMontos({ ...montos, [f.factura]: e.target.value })} className={`input w-32 !py-0.5 text-right text-xs ${num(montos[f.factura]) > f.saldo + 0.01 ? "border-red-500" : ""}`} inputMode="decimal" aria-label={`Monto para la factura ${f.factura}`} />}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {sinFactura.length > 0 && (
        <details>
          <summary className="cursor-pointer"><b>Cargas sin factura ({sinFactura.length})</b> <span className="text-gray-500">— se aplican enteras</span></summary>
          <div className="mt-1 pl-4">{sinFactura.map((c) => (
            <label key={c.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="carga" value={c.id} checked={sel.has(c.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} /> {c.fecha} · {c.remito || "sin remito"} · {fmt(c.litros)} l · $ {fmt(c.importe, 2)} · {c.acopio}</label>
          ))}</div>
        </details>
      )}
    </div>
  );
}
