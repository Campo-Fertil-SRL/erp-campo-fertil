"use client";
// FB-379: el canje se va calculando mientras se cargan toneladas y precio
import { useState } from "react";

const n = (t: string) => { const x = t.trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x) || 0; };
const $ = (v: number) => v.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
const r2 = (v: number) => Math.round(v * 100) / 100;

export function CalculoCanje() {
  const [t, setT] = useState(""), [p, setP] = useState("");
  const sub = r2(n(t) * n(p)), iva = r2(sub * 0.105), com = r2(sub * 0.01), comIva = r2(com * 0.21), ret = r2(sub * 0.1), neto = r2(sub + iva - com - comIva - ret);
  return (<>
    <label className="block"><span className="etiqueta">Toneladas *</span><input name="toneladas" required inputMode="decimal" className="input" value={t} onChange={(e) => setT(e.target.value)} /></label>
    <label className="block"><span className="etiqueta">Precio por tonelada ($) *</span><input name="precioTonelada" required inputMode="decimal" className="input" value={p} onChange={(e) => setP(e.target.value)} /></label>
    {sub > 0 && (
      <table className="text-xs sm:col-span-2 lg:col-span-4"><tbody>
        <tr><td className="pr-4">Subtotal</td><td className="text-right">{$(sub)}</td><td className="pl-6 pr-4">− Comisión corredor 1 %</td><td className="text-right">{$(com)}</td></tr>
        <tr><td className="pr-4">+ IVA 10,5 %</td><td className="text-right">{$(iva)}</td><td className="pl-6 pr-4">− IVA comisión 21 %</td><td className="text-right">{$(comIva)}</td></tr>
        <tr><td className="pr-4">Total con IVA</td><td className="text-right">{$(sub + iva)}</td><td className="pl-6 pr-4">− 10 % (se cobra al final)</td><td className="text-right">{$(ret)}</td></tr>
        <tr className="font-semibold"><td colSpan={2} /><td className="pl-6 pr-4">Crédito del canje</td><td className="text-right">{$(neto)}</td></tr>
      </tbody></table>
    )}
  </>);
}
