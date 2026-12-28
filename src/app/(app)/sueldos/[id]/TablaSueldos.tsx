"use client";
// FB-350: sueldos de un mes: elegir a quién se paga y cuánto (todo el saldo, un % o un importe), y cargar el Plus.
import { useMemo, useState } from "react";
import "./TablaSueldos.css";

export interface FilaTabla { id: number; legajo: string; nombre: string; gremio: string; area: string; neto: string; sinRecibo: boolean; plus: string; ajustePlus: string; cobraPlus: boolean; plusInfo: string; plusManual: boolean; adelantos: string; aPagar: string; pagado: string; saldo: string; saldoRecibo: string; saldoPlus: string; estado: string; soloBanco: boolean; montoBanco: string }
const n = (v: string) => Number(v) || 0;
const $ = (v: number | string) => `$ ${n(String(v)).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (t: string) => { const x = t.trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x) || 0; };
// FB-458: importe escrito a mano: «100.000» es cien mil (puntos de miles), «1.500,50» también se entiende
const importeEscrito = (t: string) => (/^\d{1,3}(\.\d{3})+$/.test(t.trim()) ? Number(t.trim().replace(/\./g, "")) : num(t));
/** FB-476: lo que cobra un chofer en el archivo del banco (como importeArchivo): el importe cargado a mano o, si no, el neto menos los adelantos, en pesos enteros. */
const ESTADO: Record<string, [string, string]> = { PAGADO: ["Pagado", "bg-green-50 text-green-800"], PARCIAL: ["Parcial", "bg-amber-50 text-amber-800"], PENDIENTE: ["Pendiente", "bg-gray-100 text-gray-700"], SOLO_BANCO: ["Chofer (liquidación)", "bg-gray-50 text-gray-500"], SIN_IMPORTE: ["Sin importe", "bg-gray-50 text-gray-500"] };
/**
 * FB-479: los importes (neto, Plus, ajuste) se guardan solos al salir del casillero (o con Enter o ✓); mientras están
 * cambiados y sin guardar, el casillero se marca.
 */
const guardarAlSalir = {
  onInput: (e: React.FormEvent<HTMLInputElement>) => { const i = e.currentTarget; i.dataset.cambio = String(i.value !== i.defaultValue); },
  onBlur: (e: React.FocusEvent<HTMLInputElement>) => { const i = e.currentTarget; if (i.value !== i.defaultValue) i.form?.requestSubmit(); },
};

export function TablaSueldos({ filas, cuentas, pagar, plus, ajuste, neto, banco, puedePagar, puedePlus, hoy }: { filas: FilaTabla[]; cuentas: { valor: string; etiqueta: string }[]; pagar: (f: FormData) => void; plus: Record<number, (f: FormData) => void>; ajuste: Record<number, (f: FormData) => void>; neto: Record<number, (f: FormData) => void>; banco: Record<number, (f: FormData) => void>; puedePagar: boolean; puedePlus: boolean; hoy: string }) {
  // FB-419: se paga sobre el recibo, el Plus o los dos
  const [sobre, setSobre] = useState<"AMBOS" | "RECIBO" | "PLUS">("AMBOS");
  const saldoDe = (f: FilaTabla) => (sobre === "RECIBO" ? f.saldoRecibo : sobre === "PLUS" ? f.saldoPlus : f.saldo);
  // FB-481: los choferes también se pagan acá (lo que va al banco por su recibo)
  const pagables = useMemo(() => filas.filter((f) => n(sobre === "RECIBO" ? f.saldoRecibo : sobre === "PLUS" ? f.saldoPlus : f.saldo) > 0), [filas, sobre]);
  const [sel, setSel] = useState<Record<number, boolean>>({});
  const [imp, setImp] = useState<Record<number, string>>({});
  const [pct, setPct] = useState("50");
  const [igual, setIgual] = useState(""); // FB-458: el mismo importe a cada uno
  const elegidos = pagables.filter((f) => sel[f.id]);
  const saldoTxt = (f: FilaTabla) => String(Math.max(0, n(saldoDe(f)))).replace(".", ",");
  const total = elegidos.reduce((a, f) => a + num(imp[f.id] ?? ""), 0);
  const poner = (modo: "saldo" | "pct" | "importe") => {
    const s: Record<number, boolean> = {}, i: Record<number, string> = {};
    const base = elegidos.length ? elegidos : pagables;
    // FB-458: «importe»: el mismo a cada uno (al que le falta menos, solo lo que le falta); FB-481: el chofer, su recibo entero
    for (const f of base) { s[f.id] = true; i[f.id] = modo === "saldo" || (f.soloBanco && modo === "pct") ? saldoTxt(f) : modo === "importe" ? String(Math.min(n(saldoDe(f)), importeEscrito(igual))).replace(".", ",") : String(Math.min(n(saldoDe(f)), Math.round((n(saldoDe(f)) * num(pct)) / 100))); }
    setSel(s); setImp({ ...imp, ...i });
  };
  return (
    <div className="space-y-3">
      {puedePagar && pagables.length > 0 && (
        <form id="pago" action={pagar} className="tarjeta grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <p className="text-sm font-semibold text-gray-700 sm:col-span-2 lg:col-span-5">Pagar (total o en partes)</p>
          <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
          <label className="block"><span className="etiqueta">Desde (caja o banco)</span><select name="cuentaId" className="input" defaultValue="" title="Opcional: sin caja, no se registra en tesorería"><option value="">Sin caja (no va a tesorería)</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Se paga</span><select name="sobre" value={sobre} onChange={(e) => { setSobre(e.target.value as typeof sobre); setSel({}); setImp({}); }} className="input"><option value="AMBOS">Recibo + Plus</option><option value="RECIBO">Solo el recibo</option><option value="PLUS">Solo el Plus</option></select></label>
          <label className="block"><span className="etiqueta">Detalle (opcional)</span><input name="descripcion" className="input" placeholder="Ej. primera parte de noviembre" /></label>
          <div className="flex items-end"><button className="btn-primario w-full" disabled={!elegidos.length || total <= 0}>Pagar {elegidos.length ? `${elegidos.length} · ${$(total)}` : ""}</button></div>
          <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
            <span className="text-gray-600">Completar {elegidos.length ? "a los elegidos" : "a todos"}:</span>
            <button type="button" className="btn-secundario" onClick={() => poner("saldo")}>Todo lo que falta</button>
            <span className="flex items-center gap-1"><input value={pct} onChange={(e) => setPct(e.target.value)} className="input w-16" inputMode="decimal" aria-label="Porcentaje" /> %</span>
            <button type="button" className="btn-secundario" onClick={() => poner("pct")}>de lo que falta {sobre === "RECIBO" ? "del recibo" : sobre === "PLUS" ? "del Plus" : "(recibo + Plus)"}</button>
            <span className="pago-sueldos__igual">$ <input value={igual} onChange={(e) => setIgual(e.target.value)} className="input pago-sueldos__igual-importe" inputMode="decimal" aria-label="Importe para cada uno" placeholder="100.000" /></span>
            <button type="button" className="btn-secundario" disabled={!(importeEscrito(igual) > 0)} onClick={() => poner("importe")} title="El mismo importe a cada uno; al que le falta menos, solo lo que le falta">a cada uno</button>
            <button type="button" className="text-xs text-gray-500 underline" onClick={() => { setSel({}); setImp({}); }}>Limpiar</button>
          </div>
        </form>
      )}
      <div className="tarjeta overflow-x-auto">
        <table className="tabla text-sm">
          <thead><tr>{puedePagar && <th><input type="checkbox" aria-label="Elegir todos" checked={pagables.length > 0 && elegidos.length === pagables.length} onChange={(e) => setSel(Object.fromEntries(pagables.map((f) => [f.id, e.target.checked])))} /></th>}<th>Legajo</th><th>Empleado</th><th className="text-right">Neto</th><th className="text-right">Plus</th><th className="text-right" title="Se suma al Plus de este mes; el mes que viene el Plus parte de Plus + ajuste y el ajuste vuelve a 0">Ajuste plus</th><th className="text-right">Adelantos</th><th className="text-right">A pagar</th><th className="text-right">Pagado</th><th className="text-right">Falta</th><th>Estado</th>{puedePagar && <th className="text-right">Pagar ahora</th>}</tr></thead>
          <tbody>{filas.map((f) => {
            const pg = n(saldoDe(f)) > 0;
            return (
              <tr key={f.id} className={f.soloBanco ? "text-gray-500" : ""}>
                {puedePagar && <td>{pg && <input type="checkbox" form="pago" name={`sel_${f.id}`} value="1" checked={!!sel[f.id]} onChange={(e) => { setSel({ ...sel, [f.id]: e.target.checked }); if (e.target.checked && !imp[f.id]) setImp({ ...imp, [f.id]: saldoTxt(f) }); }} aria-label={`Pagar a ${f.nombre}`} />}</td>}
                <td>{f.legajo}</td>
                <td className="min-w-56">{f.nombre}<span className="block text-xs text-gray-500">{f.gremio} · {f.area}</span></td>
                <td className="whitespace-nowrap text-right">{puedePlus && f.sinRecibo && neto[f.id] ? (
                  <form action={neto[f.id]} className="flex items-center justify-end gap-1"><input {...guardarAlSalir} name="neto" defaultValue={f.neto.replace(".", ",")} className="input w-28 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Neto de ${f.nombre}`} /><button className="text-xs text-marca-700 hover:underline" title="Guardar neto">✓</button></form>
                ) : $(f.neto)}</td>
                <td className="text-right">
                  {puedePlus && !f.soloBanco && plus[f.id] ? (
                    <form action={plus[f.id]} className="flex items-center justify-end gap-1"><input {...guardarAlSalir} name="plus" defaultValue={f.plus.replace(".", ",")} className="input w-28 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Plus de ${f.nombre}`} /><button className="text-xs text-marca-700 hover:underline" title="Guardar Plus">✓</button></form>
                  ) : $(f.plus)}
                  {f.plusInfo && <span className="block text-xs text-gray-500">{f.plusInfo}</span>}
                </td>
                <td className="text-right">
                  {puedePlus && !f.soloBanco && f.cobraPlus && ajuste[f.id] ? (
                    <form action={ajuste[f.id]} className="flex items-center justify-end gap-1"><input {...guardarAlSalir} name="ajuste" defaultValue={n(f.ajustePlus) ? f.ajustePlus.replace(".", ",") : ""} placeholder="0" className="input w-24 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Ajuste del Plus de ${f.nombre}`} /><button className="text-xs text-marca-700 hover:underline" title="Guardar ajuste">✓</button></form>
                  ) : n(f.ajustePlus) ? $(f.ajustePlus) : "—"}
                </td>
                <td className="whitespace-nowrap text-right">{n(f.adelantos) ? `− ${$(f.adelantos)}` : "—"}</td>
                {/* FB-476: el chofer cobra lo que va al banco (el neto, o el importe cargado a mano) */}
                <td className="whitespace-nowrap text-right font-medium">{$(f.aPagar)}{f.soloBanco && <span className="block text-xs font-normal text-gray-500">al banco</span>}</td>
                <td className="whitespace-nowrap text-right">{$(f.pagado)}</td>
                <td className="whitespace-nowrap text-right font-medium">{$(f.saldo)}{!f.soloBanco && n(f.saldo) > 0 && n(f.saldoPlus) > 0 && <span className="block text-xs font-normal text-gray-500">recibo {$(f.saldoRecibo)} · plus {$(f.saldoPlus)}</span>}</td>
                <td className="whitespace-nowrap"><span className={`rounded px-1.5 py-0.5 text-xs ${ESTADO[f.estado][1]}`}>{ESTADO[f.estado][0]}</span></td>
                {puedePagar && <td className="text-right">{pg && <input form="pago" name={`pagar_${f.id}`} value={imp[f.id] ?? ""} onChange={(e) => setImp({ ...imp, [f.id]: e.target.value })} onFocus={() => !sel[f.id] && setSel({ ...sel, [f.id]: true })} className="input w-32 !py-1 text-right text-sm" inputMode="decimal" placeholder={saldoTxt(f)} aria-label={`Importe para ${f.nombre}`} />}
                  {f.soloBanco && banco[f.id] && <>
                  {/* FB-390: cuánto se carga en el archivo del banco (vacío = el neto del recibo) */}
                  <form action={banco[f.id]} className="mt-1 flex items-center justify-end gap-1"><input {...guardarAlSalir} name="banco" defaultValue={f.montoBanco ? f.montoBanco.replace(".", ",") : ""} placeholder={String(Math.round(n(f.neto)))} className="input w-32 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Al banco para ${f.nombre}`} title="Cuánto se carga en el archivo del banco (vacío = el neto)" /><button className="text-xs text-marca-700 hover:underline" title="Guardar">✓</button></form>
                  <span className="block text-xs text-gray-500">{f.montoBanco ? "al banco (a mano)" : "al banco: el neto"}</span>
                  </>}
                </td>}
              </tr>
            );
          })}</tbody>
          {/* FB-368: totales de cada columna (los choferes, que van por su liquidación, en un renglón aparte) */}
          <tfoot className="border-t-2 border-gray-300 font-semibold">
            {(() => {
              const sum = (fs: FilaTabla[], k: "neto" | "plus" | "ajustePlus" | "adelantos" | "aPagar" | "pagado" | "saldo") => fs.reduce((a, f) => a + n(f[k]), 0);
              const p = filas.filter((f) => !f.soloBanco), ch = filas.filter((f) => f.soloBanco);
              return (<>
                <tr>
                  {puedePagar && <td />}<td colSpan={2}>{ch.length > 0 ? "Subtotal sin choferes" : "Total"} ({p.length} empleados)</td>
                  <td className="whitespace-nowrap text-right">{$(sum(p, "neto"))}</td><td className="whitespace-nowrap text-right">{$(sum(p, "plus"))}</td><td className="whitespace-nowrap text-right">{sum(p, "ajustePlus") ? $(sum(p, "ajustePlus")) : "—"}</td>
                  <td className="whitespace-nowrap text-right">{sum(p, "adelantos") ? `− ${$(sum(p, "adelantos"))}` : "—"}</td>
                  <td className="whitespace-nowrap text-right">{$(sum(p, "aPagar"))}</td><td className="whitespace-nowrap text-right">{$(sum(p, "pagado"))}</td><td className="whitespace-nowrap text-right">{$(sum(p, "saldo"))}</td>
                  <td />{puedePagar && <td className="whitespace-nowrap text-right">{total && !ch.length ? $(total) : ""}</td>}
                </tr>
                {ch.length > 0 && (
                  <tr className="font-normal text-gray-500">
                    {puedePagar && <td />}<td colSpan={2}>Choferes ({ch.length})</td>
                    <td className="whitespace-nowrap text-right">{$(sum(ch, "neto"))}</td><td /><td />
                    <td className="whitespace-nowrap text-right">{sum(ch, "adelantos") ? `− ${$(sum(ch, "adelantos"))}` : "—"}</td>
                    <td className="whitespace-nowrap text-right">{$(sum(ch, "aPagar"))}</td><td className="whitespace-nowrap text-right">{$(sum(ch, "pagado"))}</td><td className="whitespace-nowrap text-right">{$(sum(ch, "saldo"))}</td><td colSpan={puedePagar ? 2 : 1} />
                  </tr>
                )}
                {/* FB-418: total general (resto de las áreas + choferes), para controlar contra el total de los recibos */}
                {ch.length > 0 && (
                  <tr className="border-t border-gray-300">
                    {puedePagar && <td />}<td colSpan={2}>Total general ({filas.length} empleados, con los choferes)</td>
                    <td className="whitespace-nowrap text-right">{$(sum(filas, "neto"))}</td><td className="whitespace-nowrap text-right">{$(sum(filas, "plus"))}</td><td className="whitespace-nowrap text-right">{sum(filas, "ajustePlus") ? $(sum(filas, "ajustePlus")) : "—"}</td>
                    <td className="whitespace-nowrap text-right">{sum(filas, "adelantos") ? `− ${$(sum(filas, "adelantos"))}` : "—"}</td>
                    <td className="whitespace-nowrap text-right">{$(sum(filas, "aPagar"))}</td><td className="whitespace-nowrap text-right">{$(sum(filas, "pagado"))}</td><td className="whitespace-nowrap text-right">{$(sum(filas, "saldo"))}</td>
                    <td />{puedePagar && <td className="whitespace-nowrap text-right">{total ? $(total) : ""}</td>}
                  </tr>
                )}
              </>);
            })()}
          </tfoot>
        </table>
      </div>
    </div>
  );
}
