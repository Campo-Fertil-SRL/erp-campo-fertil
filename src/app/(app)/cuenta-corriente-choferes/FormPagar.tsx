"use client";
import { useMemo, useState } from "react";
import { CampoMonto } from "@/components/CampoMonto";

type Item = { id: number; tipo: "liquidacion" | "ajuste" | "adelanto"; texto: string; importe: number; fecha: string };
const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const fechaAr = (s: string) => s.split("-").reverse().join("/");
const centavos = (n: number) => Math.round(n * 100);

/**
 * Elegir qué liquidaciones y ajustes pagar y qué adelantos descontar; el total se ve al instante (FB-030).
 * FB-086: filtro por fechas (deja tildado solo lo del período). FB-087: monto pagado; si es más, la diferencia
 * queda como adelanto en contra del chofer para el próximo pago. FB-107: si es menos, lo que falta de lo último
 * elegido queda como ajuste a favor del chofer, pendiente para el próximo pago.
 */
export function FormPagar({ accion, items, cuentas, medios, hoy }: { accion: (f: FormData) => void; items: Item[]; cuentas: { valor: string; etiqueta: string }[]; medios: string[]; hoy: string }) {
  const [desde, setDesde] = useState(""), [hasta, setHasta] = useState("");
  const visibles = useMemo(() => items.filter((i) => (!desde || i.fecha >= desde) && (!hasta || i.fecha <= hasta)), [items, desde, hasta]);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set(items.map((i) => `${i.tipo}-${i.id}`)));
  const [monto, setMonto] = useState<string | null>(null); // null = igual al total
  const clave = (i: Item) => `${i.tipo}-${i.id}`;
  const filtrar = (d: string, h: string) => {
    setDesde(d); setHasta(h); setMonto(null);
    setElegidos(new Set(items.filter((i) => (!d || i.fecha >= d) && (!h || i.fecha <= h)).map(clave)));
  };
  const enUso = visibles.filter((i) => elegidos.has(clave(i)));
  const total = enUso.reduce((a, i) => a + i.importe, 0);
  const pagado = monto === null || monto === "" ? total : Number(monto);
  const dif = (centavos(pagado) - centavos(total)) / 100;
  const alternar = (k: string) => setElegidos((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const todos = (si: boolean) => setElegidos(si ? new Set(visibles.map(clave)) : new Set());
  return (
    <form action={accion} className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label><span className="etiqueta">Desde</span><input type="date" value={desde} onChange={(e) => filtrar(e.target.value, hasta)} className="input w-auto" /></label>
        <label><span className="etiqueta">Hasta</span><input type="date" value={hasta} onChange={(e) => filtrar(desde, e.target.value)} className="input w-auto" /></label>
        {(desde || hasta) && <button type="button" className="btn-secundario" onClick={() => filtrar("", "")}>Ver todo</button>}
        <span className="text-xs text-gray-500">{visibles.length} de {items.length} pendiente(s){desde || hasta ? " en el período" : ""}</span>
      </div>
      <table className="tabla">
        <thead><tr>
          <th><input type="checkbox" checked={visibles.length > 0 && enUso.length === visibles.length} onChange={(e) => todos(e.target.checked)} className="h-4 w-4 accent-marca-600" aria-label="Tildar todo" /></th>
          <th>Fecha</th><th>Concepto</th><th className="text-right">Importe</th>
        </tr></thead>
        <tbody>
          {visibles.length === 0 && <tr><td colSpan={4} className="text-gray-500">No hay pendientes en esas fechas.</td></tr>}
          {visibles.map((i) => {
            const k = clave(i);
            return (
              <tr key={k}>
                <td><input type="checkbox" name={i.tipo} value={i.id} checked={elegidos.has(k)} onChange={() => alternar(k)} className="h-4 w-4 accent-marca-600" aria-label={i.texto} /></td>
                <td className="whitespace-nowrap">{fechaAr(i.fecha)}</td>
                <td>{i.texto}</td>
                <td className={`text-right ${i.importe < 0 ? "text-red-700" : ""}`}>{pesos(i.importe)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={`text-base font-semibold ${total < 0 ? "text-red-700" : ""}`}>Total de lo elegido: {pesos(total)}{total < 0 && <span className="block text-sm font-normal">Lo elegido da saldo en contra del chofer: sacá adelantos o ajustes en contra.</span>}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label><span className="etiqueta">Monto pagado *</span>
          <CampoMonto name={monto === null ? undefined : "montoPagado"} value={monto === null ? String(Math.max(total, 0).toFixed(2)) : monto} onValor={setMonto} className="input" />
        </label>
        <label><span className="etiqueta">Fecha de pago *</span><input type="date" name="fecha" defaultValue={hoy} className="input" required /></label>
        <label><span className="etiqueta">Medio *</span><select name="medio" className="input">{medios.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label><span className="etiqueta">Sale de (caja o banco)</span><select name="cuentaId" className="input"><option value="">Sin registrar en caja/banco</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
        <label><span className="etiqueta">Descripción del pago</span><input name="observaciones" className="input" maxLength={500} placeholder="Ej. pago sueldo julio, transferencia Macro" /></label>
      </div>
      {dif > 0 && enUso.length > 0 && <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Se paga <b>{pesos(dif)}</b> de más: queda en la cuenta del chofer como adelanto (saldo en contra) y se descuenta en el próximo pago.</p>}
      {dif < 0 && total >= 0 && pagado > 0 && <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Se paga <b>{pesos(-dif)}</b> menos que lo elegido: lo que falta de lo último elegido queda como un ajuste a favor del chofer (comprobante aparte), pendiente para el próximo pago.</p>}
      <button className="btn-primario" disabled={!enUso.length || total < 0 || !(pagado > 0 || (pagado === 0 && total === 0))}>Registrar orden de pago</button>
    </form>
  );
}
