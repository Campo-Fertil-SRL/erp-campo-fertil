"use client";
// FB-397: al liquidar, se eligen las CTG pendientes de liquidar que se aplican a este contrato (hasta completarlo; una CTG
// puede quedar repartida entre dos contratos). Las toneladas liquidadas se completan con la suma (se pueden cambiar).
import { useState } from "react";

export interface CtgPendiente { id: number; numero: string; fecha: string; ctg: string; comprador: string; destino: string; pendiente: number; mismoComprador: boolean }
const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 3 });
const num = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;

export function ElegirCtg({ ctgs, saldo }: { ctgs: CtgPendiente[]; saldo: number }) {
  const [tns, setTns] = useState<Record<number, string>>({});
  const [todas, setTodas] = useState(false);
  const total = Object.values(tns).reduce((a, t) => a + num(t), 0);
  const visibles = todas ? ctgs : ctgs.filter((c) => c.mismoComprador);
  const tildar = (c: CtgPendiente, si: boolean) => setTns((x) => {
    const n = { ...x };
    if (!si) { delete n[c.id]; return n; }
    const usado = Object.entries(n).reduce((a, [, t]) => a + num(t), 0);
    const toma = Math.max(0, Math.min(c.pendiente, Math.round((saldo - usado) * 1000) / 1000));
    n[c.id] = String(toma).replace(".", ",");
    return n;
  });
  return (
    <div className="rounded-md border border-marca-200 p-2">
      <div className="mb-1 flex flex-wrap items-center gap-3 text-sm">
        <b>CTG pendientes de liquidar</b>
        <span className="text-gray-600">Elegí las que se aplican a este contrato (le quedan {fmt(saldo)} t). Al tildar, se completa hasta el saldo: si una CTG no entra entera, queda el resto pendiente para otro contrato.</span>
        {ctgs.some((c) => !c.mismoComprador) && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las de otros compradores</label>}
      </div>
      {!visibles.length ? <p className="p-2 text-sm text-gray-500">No hay CTG pendientes de liquidar{todas ? "" : " entregadas a este comprador"}.</p> : (
        <div className="max-h-96 overflow-auto">
          <table className="tabla text-sm">
            <thead><tr><th /><th>Egreso</th><th>Fecha</th><th>CTG</th><th>Se entregó a</th><th>Destino</th><th className="text-right">Pendiente (t)</th><th className="text-right">Aplicar (t)</th></tr></thead>
            <tbody>{visibles.map((c) => (
              <tr key={c.id} className={tns[c.id] !== undefined ? "bg-marca-50" : ""}>
                <td><input type="checkbox" checked={tns[c.id] !== undefined} onChange={(e) => tildar(c, e.target.checked)} aria-label={`Liquidar la CTG ${c.ctg}`} /></td>
                <td>{c.numero}</td><td className="whitespace-nowrap">{c.fecha}</td><td className="text-xs">{c.ctg}</td><td className="text-xs">{c.comprador}</td><td className="text-xs">{c.destino}</td>
                <td className="text-right">{fmt(c.pendiente)}</td>
                <td className="text-right">{tns[c.id] !== undefined && <input name={`ctg__${c.id}`} value={tns[c.id]} onChange={(e) => setTns({ ...tns, [c.id]: e.target.value })} className="input w-28 !py-1 text-right text-sm" inputMode="decimal" />}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {total > 0 && <p className={`mt-1 text-sm ${total > saldo + 0.0005 ? "text-red-700" : "text-gray-700"}`}>Elegidas: <b>{fmt(total)} t</b>{total > saldo + 0.0005 ? ` · pasan el saldo del contrato (${fmt(saldo)} t)` : ""}. Si dejás vacías las «Toneladas liquidadas», se usa esta suma.</p>}
    </div>
  );
}
