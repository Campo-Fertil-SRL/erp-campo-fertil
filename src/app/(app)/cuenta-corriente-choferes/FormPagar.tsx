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
 * elegido queda como ajuste a favor del chofer, pendiente para el próximo pago. FB-111: varios medios (ej. cheque +
 * efectivo), cada uno con su importe y su caja o banco; lo pagado es la suma.
 */
export function FormPagar({ accion, items, cuentas, medios, hoy }: { accion: (f: FormData) => void; items: Item[]; cuentas: { valor: string; etiqueta: string }[]; medios: string[]; hoy: string }) {
  const [desde, setDesde] = useState(""), [hasta, setHasta] = useState("");
  const visibles = useMemo(() => items.filter((i) => (!desde || i.fecha >= desde) && (!hasta || i.fecha <= hasta)), [items, desde, hasta]);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set(items.map((i) => `${i.tipo}-${i.id}`)));
  const [monto, setMonto] = useState<string | null>(null); // null = igual al total
  type Medio = { k: number; medio: string; importe: string; cuentaId: string; ref: string };
  const [lineas, setLineas] = useState<Medio[]>([{ k: 0, medio: medios[0], importe: "", cuentaId: "", ref: "" }]);
  const varios = lineas.length > 1;
  const cambiar = (k: number, c: Partial<Medio>) => setLineas((ls) => ls.map((l) => (l.k === k ? { ...l, ...c } : l)));
  const clave = (i: Item) => `${i.tipo}-${i.id}`;
  const filtrar = (d: string, h: string) => {
    setDesde(d); setHasta(h); setMonto(null);
    setElegidos(new Set(items.filter((i) => (!d || i.fecha >= d) && (!h || i.fecha <= h)).map(clave)));
  };
  const enUso = visibles.filter((i) => elegidos.has(clave(i)));
  const total = enUso.reduce((a, i) => a + i.importe, 0);
  const sumaMedios = lineas.reduce((a, l) => a + (Number(l.importe) || 0), 0);
  const pagado = varios ? Math.round(sumaMedios * 100) / 100 : monto === null || monto === "" ? total : Number(monto);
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
      <div className="grid gap-3 sm:grid-cols-3">
        <label><span className="etiqueta">Monto pagado *</span>
          {varios
            ? <p className="input bg-gray-50">{pesos(pagado)} <span className="text-xs text-gray-500">(suma de los medios)</span></p>
            : <CampoMonto name={monto === null ? undefined : "montoPagado"} value={monto === null ? String(Math.max(total, 0).toFixed(2)) : monto} onValor={setMonto} className="input" />}
        </label>
        <label><span className="etiqueta">Fecha de pago *</span><input type="date" name="fecha" defaultValue={hoy} className="input" required /></label>
        <label><span className="etiqueta">Descripción del pago</span><input name="observaciones" className="input" maxLength={500} placeholder="Ej. pago sueldo julio" /></label>
      </div>
      <div className="rounded-md border border-gray-200 p-3">
        <p className="etiqueta mb-2">Medios de pago</p>
        <div className="space-y-2">
          {lineas.map((l) => (
            <div key={l.k} className="grid items-end gap-2 sm:grid-cols-[10rem_10rem_1fr_10rem_auto]">
              <label><span className="text-xs text-gray-500">Medio *</span><select name="medMedio" value={l.medio} onChange={(e) => cambiar(l.k, { medio: e.target.value })} className="input">{medios.map((m) => <option key={m}>{m}</option>)}</select></label>
              <label><span className="text-xs text-gray-500">Importe {varios && "*"}</span>
                {varios
                  ? <CampoMonto name="medImporte" value={l.importe} onValor={(v) => cambiar(l.k, { importe: v })} className="input" />
                  : <><p className="input bg-gray-50 text-gray-500">{pesos(pagado)}</p><input type="hidden" name="medImporte" value="" /></>}
              </label>
              <label><span className="text-xs text-gray-500">Sale de (caja o banco)</span><select name="medCuenta" value={l.cuentaId} onChange={(e) => cambiar(l.k, { cuentaId: e.target.value })} className="input"><option value="">Sin registrar en caja/banco</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
              <label><span className="text-xs text-gray-500">{l.medio === "Cheque" ? "N° de cheque" : "N° / referencia"}</span><input name="medRef" value={l.ref} onChange={(e) => cambiar(l.k, { ref: e.target.value })} className="input" maxLength={60} /></label>
              {varios ? <button type="button" className="btn-secundario px-2" aria-label="Quitar medio" onClick={() => setLineas((ls) => ls.filter((x) => x.k !== l.k))}>✕</button> : <span />}
            </div>
          ))}
        </div>
        <button type="button" className="mt-2 text-sm text-marca-700 hover:underline" onClick={() => setLineas((ls) => [...(ls.length === 1 && !ls[0].importe ? [{ ...ls[0], importe: pagado > 0 ? pagado.toFixed(2) : "" }] : ls), { k: Math.max(...ls.map((x) => x.k)) + 1, medio: medios.find((m) => m !== ls.at(-1)?.medio) ?? medios[0], importe: "", cuentaId: "", ref: "" }])}>+ Agregar otro medio (ej. cheque + efectivo)</button>
      </div>
      {dif > 0 && enUso.length > 0 && <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Se paga <b>{pesos(dif)}</b> de más: queda en la cuenta del chofer como adelanto (saldo en contra) y se descuenta en el próximo pago.</p>}
      {dif < 0 && total >= 0 && pagado > 0 && <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Se paga <b>{pesos(-dif)}</b> menos que lo elegido: lo que falta de lo último elegido queda como un ajuste a favor del chofer (comprobante aparte), pendiente para el próximo pago.</p>}
      <button className="btn-primario" disabled={!enUso.length || total < 0 || !(pagado > 0 || (pagado === 0 && total === 0)) || (varios && lineas.some((l) => !(Number(l.importe) > 0)))}>Registrar orden de pago</button>
    </form>
  );
}
