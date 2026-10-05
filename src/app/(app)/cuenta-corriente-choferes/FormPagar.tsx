"use client";
import { useState } from "react";

type Item = { id: number; tipo: "liquidacion" | "ajuste" | "adelanto"; texto: string; importe: number };
const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

/** Elegir qué liquidaciones y ajustes pagar y qué adelantos descontar; el total se ve al instante (FB-030). */
export function FormPagar({ accion, items, cuentas, medios, hoy }: { accion: (f: FormData) => void; items: Item[]; cuentas: { valor: string; etiqueta: string }[]; medios: string[]; hoy: string }) {
  const [elegidos, setElegidos] = useState<Set<string>>(new Set(items.map((i) => `${i.tipo}-${i.id}`)));
  const total = items.filter((i) => elegidos.has(`${i.tipo}-${i.id}`)).reduce((a, i) => a + i.importe, 0);
  const alternar = (k: string) => setElegidos((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <form action={accion} className="space-y-3">
      <table className="tabla">
        <thead><tr><th></th><th>Concepto</th><th className="text-right">Importe</th></tr></thead>
        <tbody>
          {items.map((i) => {
            const k = `${i.tipo}-${i.id}`;
            return (
              <tr key={k}>
                <td><input type="checkbox" name={i.tipo} value={i.id} checked={elegidos.has(k)} onChange={() => alternar(k)} className="h-4 w-4 accent-marca-600" aria-label={i.texto} /></td>
                <td>{i.texto}</td>
                <td className={`text-right ${i.importe < 0 ? "text-red-700" : ""}`}>{pesos(i.importe)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={`text-base font-semibold ${total < 0 ? "text-red-700" : ""}`}>Total a pagar: {pesos(total)}{total < 0 && <span className="block text-sm font-normal">Lo elegido da saldo en contra del chofer: sacá adelantos o ajustes en contra.</span>}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label><span className="etiqueta">Fecha de pago *</span><input type="date" name="fecha" defaultValue={hoy} className="input" required /></label>
        <label><span className="etiqueta">Medio *</span><select name="medio" className="input">{medios.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label><span className="etiqueta">Sale de (caja o banco)</span><select name="cuentaId" className="input"><option value="">Sin registrar en caja/banco</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
        <label><span className="etiqueta">Descripción del pago</span><input name="observaciones" className="input" maxLength={500} placeholder="Ej. pago sueldo julio, transferencia Macro" /></label>
      </div>
      <button className="btn-primario" disabled={!elegidos.size || total < 0}>Registrar orden de pago</button>
    </form>
  );
}
