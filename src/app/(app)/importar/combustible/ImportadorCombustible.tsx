"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarCombustibleAccion, revisarCombustibleAccion } from "./acciones";

const fmtFecha = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const pesos = (v?: string | number | null) => (v !== null && v !== undefined && v !== "NaN" ? Number(v).toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 }) : "—");
const num = (v: string | number) => Number(v).toLocaleString("es-AR", { maximumFractionDigits: 2 });

export function ImportadorCombustible() {
  const [revision, revisar, revisando] = useActionState(revisarCombustibleAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarCombustibleAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const validas = previa?.filas.filter((f) => !f.errores.length) ?? [];
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const litros = aImportar.reduce((a, f) => a + Number(f.litros ?? 0), 0), importe = aImportar.reduce((a, f) => a + Number(f.importe ?? 0), 0);
  const r = confirmacion?.resultado;

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        <p>{r.cargas} carga(s) · {num(r.litros)} litros · {pesos(r.importe)}{r.proveedoresNuevos ? ` · ${r.proveedoresNuevos} proveedor(es) nuevo(s)` : ""}.</p>
        <div className="flex flex-wrap gap-2 pt-2"><Link href="/flota/combustible" className="btn-primario">Ver combustible</Link><Link href="/rentabilidad-flota" className="btn-secundario">Ver rentabilidad de flota</Link><a href="" className="btn-secundario">Importar otro archivo</a></div>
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
              <thead className="sticky top-0 z-10"><tr className="[&>th]:!bg-marca-50"><th>Incluir</th><th>Fila</th><th>Día</th><th>Proveedor</th><th>Dominio</th><th className="text-right">Litros</th><th className="text-right">Importe</th><th className="text-right">$/l</th><th>Observaciones</th></tr></thead>
              <tbody>
                {previa.filas.map((f) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td><td className="whitespace-nowrap">{fmtFecha(f.fecha) || f.fechaTexto}</td>
                      <td>{f.proveedor ?? (f.proveedorTexto || "—")}</td><td className="font-medium">{f.equipo ?? f.dominioTexto}</td>
                      <td className="text-right tabular-nums">{f.litros && f.litros !== "NaN" ? num(f.litros) : f.litrosTexto || "—"}</td>
                      <td className="text-right tabular-nums">{f.importe && f.importe !== "NaN" ? pesos(f.importe) : f.importeTexto || "—"}</td>
                      <td className="text-right tabular-nums">{f.precioLitro ? pesos(f.precioLitro) : "—"}</td>
                      <td className="min-w-56 text-xs">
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
            <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : `Importar ${aImportar.length} carga(s) · ${num(litros)} l · ${pesos(importe)}`}</button>
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error).</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
