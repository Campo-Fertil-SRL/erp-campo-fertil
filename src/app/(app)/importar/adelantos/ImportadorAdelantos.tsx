"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarAdelantosAccion, revisarAdelantosAccion } from "./acciones";

const fmtFecha = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const pesos = (v?: string | null) => (v ? Number(v).toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 }) : "—");

export function ImportadorAdelantos() {
  const [revision, revisar, revisando] = useActionState(revisarAdelantosAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarAdelantosAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const validas = previa?.filas.filter((f) => !f.errores.length) ?? [];
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const totalElegido = aImportar.reduce((a, f) => a + Number(f.importe ?? 0), 0);
  const r = confirmacion?.resultado;

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        <ul className="list-disc pl-5">
          <li>{r.adelantos} adelanto(s) cargados por {pesos(r.total)}{r.desde ? ` (del ${fmtFecha(r.desde)} al ${fmtFecha(r.hasta)})` : ""}</li>
          <li>{r.choferes} chofer(es): ya figuran en su cuenta corriente y se descuentan al pagarles</li>
        </ul>
        <div className="flex gap-2 pt-2"><Link href="/adelantos" className="btn-primario">Ver los adelantos</Link><Link href="/cuenta-corriente-choferes" className="btn-secundario">Ver cuentas corrientes</Link><a href="" className="btn-secundario">Importar otro archivo</a></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form action={revisar} className="tarjeta flex flex-wrap items-end gap-3 p-4">
        <label className="block">
          <span className="etiqueta">Archivo (.xlsx o .csv)</span>
          <input type="file" name="archivo" accept=".xlsx,.csv,.txt" required className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-marca-600 file:px-3 file:py-2 file:text-white" />
        </label>
        <button className="btn-secundario" disabled={revisando}>{revisando ? "Revisando…" : "Revisar archivo"}</button>
        {revision?.error && <p className="w-full text-sm text-red-700">{revision.error}</p>}
      </form>

      {previa && (
        <div className="tarjeta p-4">
          <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
            <b>{revision?.archivo}</b><span>{previa.filas.length} filas</span>
            <span className="text-green-700">{validas.length} para importar</span>
            {previa.filas.length > validas.length && <span className="text-red-700">{previa.filas.length - validas.length} con errores (no se importan)</span>}
          </div>
          <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla">
              <thead className="sticky top-0 z-10"><tr className="[&>th]:!bg-marca-50"><th>Incluir</th><th>Fila</th><th>Fecha</th><th>Chofer</th><th>Concepto</th><th className="text-right">Importe</th><th>Observaciones</th></tr></thead>
              <tbody>
                {previa.filas.map((f) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td><td className="whitespace-nowrap">{fmtFecha(f.fecha) || f.fechaTexto}</td><td className="font-medium">{f.choferNombre ?? f.chofer}</td><td>{f.concepto || "—"}</td>
                      <td className="text-right tabular-nums">{f.importe ? pesos(f.importe) : f.importeTexto || "—"}</td>
                      <td className="min-w-64 text-xs">
                        {f.errores.map((e) => <span key={e} className="block text-red-700">✖ {e}</span>)}
                        {f.avisos.map((a) => <span key={a} className="block text-gray-600">• {a}</span>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <form action={confirmar} className="mt-3 flex flex-wrap items-center gap-3">
            <input type="hidden" name="archivo" value={revision?.archivo ?? ""} />
            <input type="hidden" name="filas" value={JSON.stringify(aImportar.map(({ errores: _e, avisos: _a, ...resto }) => resto))} />
            <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : `Importar ${aImportar.length} adelanto(s) · ${pesos(String(totalElegido))}`}</button>
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Las filas con errores no se importan: corregilas y volvé a subir el archivo (lo ya cargado no se duplica).</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
