"use client";
// FB-421: el archivo del banco de lo que falta (del recibo o del Plus): se elige a quiénes y cuánto (todo o un %), y al
// bajarlo queda registrado como pago sobre el recibo / el Plus, así lo que falta se recalcula para el próximo archivo.
// Los choferes van en el archivo del recibo pero no se registran (van por su liquidación).
import { useEffect, useState } from "react";
import { VentanaEmergente } from "@/components/VentanaEmergente";

export type FilaPendiente = { linea: number; nombre: string; legajo: string; importe: number; cbu: boolean; chofer: boolean };
const $ = (v: number) => `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (t: string) => { const x = t.trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x) || 0; };

export function ArchivoYPago({ etiqueta, tipo, filas, cuentas, hoy, accion }: { etiqueta: React.ReactNode; tipo: "recibo" | "plus"; filas: FilaPendiente[]; cuentas: { valor: string; etiqueta: string }[]; hoy: string; accion: (f: FormData) => void }) {
  const posibles = filas.filter((f) => f.importe > 0 && f.cbu);
  const [sel, setSel] = useState<Record<number, boolean>>(() => Object.fromEntries(posibles.map((f) => [f.linea, true])));
  const [imp, setImp] = useState<Record<number, string>>(() => Object.fromEntries(posibles.map((f) => [f.linea, String(f.importe)])));
  const [pct, setPct] = useState("100");
  const elegidas = posibles.filter((f) => sel[f.linea] && num(imp[f.linea] ?? "") > 0);
  const total = elegidas.reduce((a, f) => a + num(imp[f.linea] ?? ""), 0);
  const deMas = elegidas.filter((f) => num(imp[f.linea] ?? "") > f.importe);
  const que = tipo === "plus" ? "del Plus" : "del recibo";
  return (
    <VentanaEmergente etiqueta={etiqueta} titulo={`Archivo del banco: lo que falta ${que}`} clase="btn-secundario">
      <form action={accion} className="text-sm">
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <label className="block"><span className="etiqueta">Fecha del pago</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
          <label className="block"><span className="etiqueta">Desde (caja o banco)</span><select name="cuentaId" className="input" defaultValue="" title="Opcional: sin caja, no se registra en tesorería"><option value="">Sin caja (no va a tesorería)</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Detalle (opcional)</span><input name="descripcion" className="input" placeholder={`Ej. 50 % ${que}`} /></label>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1"><input value={pct} onChange={(e) => setPct(e.target.value)} className="input w-20 !py-1" inputMode="decimal" aria-label="Porcentaje" /> %</span>
          <button type="button" className="btn-secundario !py-1" onClick={() => setImp(Object.fromEntries(posibles.map((f) => [f.linea, f.chofer ? String(f.importe) : String(Math.min(f.importe, Math.round((f.importe * num(pct)) / 100)))])))}>de lo que falta {que} a todos</button>
          <button type="button" className="text-marca-700 underline" onClick={() => setSel(Object.fromEntries(posibles.map((f) => [f.linea, true])))}>Tildar todos</button>
          <button type="button" className="text-marca-700 underline" onClick={() => setSel({})}>Destildar todos</button>
          <span className="text-gray-600">{elegidas.length} de {posibles.length} · <b>{$(total)}</b></span>
        </div>
        <div className="max-h-[55vh] overflow-y-auto">
          <table className="tabla text-sm">
            <thead><tr><th /><th>Legajo</th><th>Empleado</th><th className="text-right">Falta {que}</th><th className="w-40 text-right">En el archivo</th></tr></thead>
            <tbody>{filas.filter((f) => f.importe > 0).map((f) => (
              <tr key={f.linea} className={f.cbu ? "" : "text-gray-400"}>
                <td>{f.cbu && <input type="checkbox" name={`sel_${f.linea}`} value="1" checked={!!sel[f.linea]} onChange={(e) => setSel({ ...sel, [f.linea]: e.target.checked })} aria-label={`Incluir a ${f.nombre}`} />}</td>
                <td>{f.legajo}</td>
                <td>{f.nombre}{!f.cbu && <span className="ml-1 text-xs text-red-700">sin CBU</span>}{f.chofer && <span className="ml-1 text-xs text-gray-500">chofer: va en el archivo, no se registra como pago</span>}</td>
                <td className="text-right">{$(f.importe)}</td>
                <td className="text-right">{f.cbu && <input name={`pagar_${f.linea}`} value={imp[f.linea] ?? ""} onChange={(e) => setImp({ ...imp, [f.linea]: e.target.value })} className="input w-36 !py-1 text-right" inputMode="decimal" readOnly={f.chofer} aria-label={`Importe de ${f.nombre}`} />}{f.chofer && <input type="hidden" name={`chofer_${f.linea}`} value="1" />}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {deMas.length > 0 && <p className="mt-2 text-red-700">Más de lo que falta: {deMas.map((f) => f.nombre).join(", ")}</p>}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
          <span className="text-xs text-gray-500">Queda registrado como pago {que} (se ve en «Pagos de este mes» y se puede anular); lo que falta se recalcula.</span>
          <button className="btn-primario" disabled={!elegidas.length || deMas.length > 0}>Registrar el pago y bajar el archivo · {$(total)}</button>
        </div>
      </form>
    </VentanaEmergente>
  );
}

/** Después de registrar el pago, baja el archivo solo (y deja el enlace por si el navegador lo bloquea). */
export function BajarArchivo({ url }: { url: string }) {
  useEffect(() => { window.location.href = url; }, [url]);
  return <a href={url} className="underline">Si el archivo no se bajó, tocá acá</a>;
}
